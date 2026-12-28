import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveConfig } from '../lib/config.js';
import { registerGptDesigner } from '../lib/register.js';
import { jsonResponse, makeFetcher, fakeAgent } from './helpers.mjs';

function makeContext({ answer, fetchImpl, activation } = {}) {
  const tools = new Map();
  const asked = [];
  const activations = [];
  const ctx = {
    tools: { register(tool) { tools.set(tool.name, tool); return () => {}; } },
    userQuestions: {
      async ask(request) {
        asked.push(request);
        if (typeof answer === 'function') return answer(request);
        if (answer !== undefined) return answer;
        return { answers: [] };
      },
    },
    credentials: { async resolve(ref) { return { value: `key-for-${ref}`, source: 'test' }; } },
    workingDirectory: { async ensure() { return ctx.cwd; } },
    subagents: {
      async startActivation(request) {
        activations.push(request);
        if (activation) return activation;
        return {
          childId: request.childId ?? 'child-1',
          result: Promise.resolve({ output: [{ type: 'text', text: '子代理结果' }], stopReason: 'completed' }),
          dispose: async () => {},
        };
      },
    },
    cwd: '/tmp',
  };
  return { ctx, tools, asked, activations };
}

function setup({ answer, fetchImpl, activation, cwd, config = {} } = {}) {
  const env = makeContext({ answer, fetchImpl, activation });
  env.ctx.cwd = cwd ?? '/tmp';
  registerGptDesigner(env.ctx, resolveConfig({ apiBase: 'https://openai.test', ...config }), {
    defineTool: (d) => d,
    credentialRef: (x) => x,
    fetchImpl,
    sleep: async () => {},
  });
  return env;
}

function exec(agent = fakeAgent()) {
  return { agent, signal: new AbortController().signal };
}

test('registers the three tools only when enabled', () => {
  const env = setup();
  assert.deepEqual([...env.tools.keys()].sort(), ['gpt_design', 'gpt_design_delegate', 'gpt_designer_models']);
});

test('gpt_designer_models lists live models newest first with notes', async () => {
  const fetchImpl = makeFetcher([jsonResponse({ data: [
    { id: 'gpt-6.1-sol', created: 100 },
    { id: 'gpt-6.3-astra', created: 300 },
    { id: 'gpt-6.2-sol', created: 200 },
    { id: 'text-embedding-3', created: 400 },
  ] })]);
  const env = setup({ fetchImpl });
  const out = await env.tools.get('gpt_designer_models').execute({}, exec());
  const a = out.indexOf('gpt-6.3-astra');
  const b = out.indexOf('gpt-6.2-sol');
  const c = out.indexOf('gpt-6.1-sol');
  assert.ok(a >= 0 && b > a && c > b, out);
  assert.ok(!out.includes('text-embedding-3'));
  assert.match(out, /最新一代/);
});

test('gpt_design asks consent, then calls chat/completions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-gpdes-'));
  try {
    await writeFile(join(dir, 's.png'), Buffer.from([137, 80, 78, 71]));
    const fetchImpl = makeFetcher([
      jsonResponse({ choices: [{ message: { content: '这是设计方案' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 2 } }),
    ]);
    const env = setup({ cwd: dir, fetchImpl, answer: { answers: [{ id: 'gpt-designer-consent', selected: ['GPT-6.3 Astra'] }] } });
    const out = await env.tools.get('gpt_design').execute({ prompt: '改一下这页', files: [{ path: 's.png', mime_type: 'image/png' }] }, exec());
    assert.match(out, /这是设计方案/);
    assert.equal(env.asked.length, 1);
    assert.match(env.asked[0].questions[0].question, /s\.png/);
    assert.ok(env.asked[0].questions[0].options.some((o) => o.label === 'GPT-6.3 Astra'));
    assert.match(fetchImpl.calls[0].url, /chat\/completions/);
    const body = JSON.parse(fetchImpl.calls[0].options.body);
    assert.equal(body.model, 'gpt-6.3-astra');
    const parts = body.messages[1].content;
    assert.ok(parts.some((p) => p.type === 'image_url' && p.image_url.url.startsWith('data:image/png;base64,')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('custom answer defers; confirmed:true asks final confirmation before calling', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-gpdes-'));
  try {
    await writeFile(join(dir, 'a.txt'), 'hello');
    const fetchImpl = makeFetcher([
      jsonResponse({ choices: [{ message: { content: '最终设计' }, finish_reason: 'stop' }] }),
    ]);
    let answer = { answers: [{ id: 'gpt-designer-consent', selected: [], custom: '先只改导航栏吧' }] };
    const env = setup({ cwd: dir, fetchImpl, answer: () => answer });
    const out1 = await env.tools.get('gpt_design').execute({ prompt: 'x', files: [{ path: 'a.txt' }] }, exec());
    assert.match(out1, /还不是同意/);
    assert.match(out1, /先只改导航栏吧/);
    assert.equal(fetchImpl.calls.length, 0);
    answer = { answers: [{ id: 'gpt-designer-consent', selected: ['确认执行'] }] };
    const out2 = await env.tools.get('gpt_design').execute({ prompt: 'x', files: [{ path: 'a.txt' }], confirmed: true }, exec());
    assert.match(env.asked[1].questions[0].question, /最终确认/);
    assert.match(out2, /最终设计/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('gpt_design_delegate spawns an openai subagent after consent', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-gpdes-'));
  try {
    const fetchImpl = makeFetcher([]);
    const env = setup({ cwd: dir, fetchImpl, answer: { answers: [{ id: 'gpt-designer-consent', selected: ['GPT-6.3 Astra'] }] } });
    const out = await env.tools.get('gpt_design_delegate').execute({ task: '做三版方案' }, exec());
    assert.match(out, /子代理结果/);
    assert.equal(env.activations.length, 1);
    assert.equal(env.activations[0].agentOptions.provider, 'openai');
    assert.equal(env.activations[0].agentOptions.model, 'gpt-6.3-astra');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
