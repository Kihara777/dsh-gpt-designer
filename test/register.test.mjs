import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveConfig } from '../lib/config.js';
import { registerGptDesigner } from '../lib/register.js';
import { jsonResponse, makeFetcher, fakeAgent } from './helpers.mjs';

function makeContext({ answer, fetchImpl, activation } = {}) {
  const tools = new Map();
  const asked = [];
  const activations = [];
  const registeredSkills = [];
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
    skills: {
      registerProvider(create) {
        if (typeof create !== 'function') throw new TypeError('create is not a function');
        registeredSkills.push(create({ signal: new AbortController().signal, invalidate() {} }));
        return () => {};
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
  return { ctx, tools, asked, activations, registeredSkills };
}

function setup({ answer, fetchImpl, activation, cwd, config = {} } = {}) {
  const env = makeContext({ answer, fetchImpl, activation });
  env.ctx.cwd = cwd ?? '/tmp';
  registerGptDesigner(env.ctx, resolveConfig({ apiBase: 'https://openai.test', ...config }), {
    defineTool: (d) => d,
    credentialRef: (x) => x,
    fetchImpl,
    sleep: async () => {},
    skillProvider: { name: 'gpt-designer', list: async () => [], get: async () => ({}) },
  });
  return env;
}

function exec(agent = fakeAgent()) {
  return { agent, signal: new AbortController().signal };
}

test('registers the four tools only when enabled', () => {
  const env = setup();
  assert.deepEqual([...env.tools.keys()].sort(), ['gpt_design', 'gpt_design_asset', 'gpt_design_delegate', 'gpt_designer_models']);
});

test('gpt_designer_models groups live models by status, with prices and a folding instruction', async () => {
  const fetchImpl = makeFetcher([jsonResponse({ data: [
    { id: 'gpt-6.1-sol', created: 100 },
    { id: 'gpt-6.3-astra', created: 300 },
    { id: 'gpt-6.2-sol', created: 200 },
    { id: 'gpt-6.2-astra', created: 250 },
    { id: 'gpt-6.3-astra-healthcare', created: 310 },
    { id: 'gpt-live-1.2', created: 320 },
    { id: 'chat-latest', created: 330 },
    { id: 'gpt-5.5-2026-04-23', created: 120 },
    { id: 'gpt-9-future', created: 400 },
    { id: 'text-embedding-3', created: 500 },
  ] })]);
  const env = setup({ fetchImpl });
  const out = await env.tools.get('gpt_designer_models').execute({}, exec());
  // 四组标题齐全，顺序：推荐 → 过时 → 不适用 → 未登记。
  const atCurrent = out.indexOf('## 推荐（当前代 / 官方推荐');
  const atLegacy = out.indexOf('## 过时（旧代');
  const atBad = out.indexOf('## 不适用于本任务');
  const atUnknown = out.indexOf('## 未登记');
  assert.ok(atCurrent >= 0 && atLegacy > atCurrent && atBad > atLegacy && atUnknown > atBad, out);
  const current = out.slice(atCurrent, atLegacy);
  const legacy = out.slice(atLegacy, atBad);
  const bad = out.slice(atBad, atUnknown);
  const unknown = out.slice(atUnknown);
  // 组内 created 新→旧。
  assert.ok(current.indexOf('gpt-6.3-astra') >= 0 && current.indexOf('gpt-6.2-sol') > current.indexOf('gpt-6.3-astra'), out);
  assert.ok(legacy.includes('gpt-6.2-astra') && legacy.includes('gpt-6.1-sol'), out);
  assert.ok(bad.includes('gpt-6.3-astra-healthcare') && bad.includes('gpt-live-1.2') && bad.includes('chat-latest') && bad.includes('gpt-5.5-2026-04-23'), out);
  assert.ok(unknown.includes('gpt-9-future'), out);
  // 定位 + 价格 + 状态。
  assert.match(out, /当前代旗舰（2026-12）· UI\/UX 设计默认/);
  assert.match(out, /\$8 输入 \/ \$40 输出 每百万 token/);
  assert.match(out, /\$2 输入 \/ \$10 输出 每百万 token/);
  assert.match(out, /\$0\.05\/分钟/);
  assert.match(out, /价格未登记，以 OpenAI 官方价目为准/);
  assert.match(out, /价格来源：OpenAI 官方定价页 https:\/\/developers\.openai\.com\/zh-Hans\/api\/docs\/pricing（2026-12-28 查得）/);
  // 结尾指示主 session 折叠后只传 1–3 个 candidates。
  assert.match(out, /折叠掉/);
  assert.match(out, /1–3 个 id 作为 candidates/);
  assert.match(out, /系列定位.*未在插件中说明/);
  assert.ok(!out.includes('text-embedding-3'));
});

test('gpt_designer_models falls back to current-generation allowedModels when the live list fails', async () => {
  const fetchImpl = makeFetcher([() => { throw new Error('network down'); }]);
  const env = setup({ fetchImpl });
  const out = await env.tools.get('gpt_designer_models').execute({}, exec());
  assert.match(out, /实时模型列表拉取失败/);
  assert.match(out, /静态备选（已按当前代推荐过滤，过时模型默认折叠）：gpt-6\.3-astra, gpt-6\.2-sol。/);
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
    const options = env.asked[0].questions[0].options;
    const labels = options.map((o) => o.label);
    // 默认折叠过时模型：只列当前代推荐 + 由智能体自行选择 + 不调用。
    assert.deepEqual(labels, ['GPT-6.3 Astra', 'GPT-6.2 Sol', '由智能体自行选择', '不调用 GPT 设计师']);
    const astra = options.find((o) => o.label === 'GPT-6.3 Astra');
    const sol = options.find((o) => o.label === 'GPT-6.2 Sol');
    // 说明含特色与花销（对模型一无所知的用户也能选）。
    assert.match(astra.description, /旗舰/);
    assert.match(astra.description, /价格：\$8 输入 \/ \$40 输出/);
    assert.match(sol.description, /兼顾智能与成本/);
    assert.match(sol.description, /价格：\$2 输入 \/ \$10 输出/);
    assert.match(fetchImpl.calls[0].url, /chat\/completions/);
    const body = JSON.parse(fetchImpl.calls[0].options.body);
    assert.equal(body.model, 'gpt-6.3-astra');
    const parts = body.messages[1].content;
    assert.ok(parts.some((p) => p.type === 'image_url' && p.image_url.url.startsWith('data:image/png;base64,')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('explicit candidates keep legacy/unsuitable models and mark them in the description', async () => {
  const fetchImpl = makeFetcher([
    jsonResponse({ choices: [{ message: { content: '旧代方案' }, finish_reason: 'stop' }] }),
  ]);
  const env = setup({
    fetchImpl,
    answer: { answers: [{ id: 'gpt-designer-consent', selected: ['GPT-6.2 Astra'] }] },
  });
  const out = await env.tools.get('gpt_design').execute({
    prompt: 'x',
    candidates: ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-5.6-sol', 'gpt-live-1.2'],
  }, exec());
  assert.match(out, /旧代方案/);
  const options = env.asked[0].questions[0].options;
  const labels = options.map((o) => o.label);
  // 显式请求保留；candidates 之外默认模型列表里的 gpt-6.2-sol 不出现。
  assert.deepEqual(labels, ['GPT-6.3 Astra', 'GPT-6.2 Astra', 'GPT-5.6 Sol', 'GPT-Live-1.2', '由智能体自行选择', '不调用 GPT 设计师']);
  const legacy = options.find((o) => o.label === 'GPT-6.2 Astra');
  assert.ok(legacy.description.startsWith('【过时·不推荐】'), legacy.description);
  assert.match(legacy.description, /\$8 输入 \/ \$40 输出/);
  const oldSol = options.find((o) => o.label === 'GPT-5.6 Sol');
  assert.ok(oldSol.description.startsWith('【过时·不推荐】'), oldSol.description);
  const live = options.find((o) => o.label === 'GPT-Live-1.2');
  assert.ok(live.description.startsWith('【不适用于本任务】'), live.description);
  assert.match(live.description, /\$0\.05\/分钟/);
  // 选项仍可选：选中过时模型后按该 id 调用。
  const body = JSON.parse(fetchImpl.calls[0].options.body);
  assert.equal(body.model, 'gpt-6.2-astra');
});

test('explicit legacy model stays in the consent options with an outdated marker', async () => {
  const env = setup({
    fetchImpl: makeFetcher([]),
    answer: { answers: [{ id: 'gpt-designer-consent', selected: ['不调用 GPT 设计师'] }] },
  });
  const out = await env.tools.get('gpt_design').execute({ prompt: 'x', model: 'gpt-5.6-sol' }, exec());
  assert.match(out, /没有同意/);
  const options = env.asked[0].questions[0].options;
  const labels = options.map((o) => o.label);
  assert.ok(labels.includes('GPT-5.6 Sol'), out);
  assert.ok(labels.includes('GPT-6.3 Astra') && labels.includes('GPT-6.2 Sol'));
  assert.ok(!labels.includes('GPT-6.2 Astra') && !labels.includes('GPT-6.1 Sol'));
  assert.ok(options.find((o) => o.label === 'GPT-5.6 Sol').description.startsWith('【过时·不推荐】'));
});

test('config whose allowedModels are all legacy still yields non-empty options with markers', async () => {
  const env = setup({
    config: { defaultModel: 'gpt-6.2-astra', allowedModels: ['gpt-6.2-astra', 'gpt-6.1-sol'] },
    answer: { answers: [{ id: 'gpt-designer-consent', selected: ['不调用 GPT 设计师'] }] },
  });
  await env.tools.get('gpt_design').execute({ prompt: 'x' }, exec());
  const options = env.asked[0].questions[0].options;
  const labels = options.map((o) => o.label);
  assert.deepEqual(labels, ['GPT-6.2 Astra', 'GPT-6.1 Sol', '由智能体自行选择', '不调用 GPT 设计师']);
  assert.ok(options.find((o) => o.label === 'GPT-6.2 Astra').description.startsWith('【过时·不推荐】'));
  assert.ok(options.find((o) => o.label === 'GPT-6.1 Sol').description.startsWith('【过时·不推荐】'));
});

test('modelPricing config override changes the price shown in consent options', async () => {
  const env = setup({
    config: { modelPricing: { 'gpt-6.3-astra': { input: 1, output: 2 } } },
    answer: { answers: [{ id: 'gpt-designer-consent', selected: ['不调用 GPT 设计师'] }] },
  });
  await env.tools.get('gpt_design').execute({ prompt: 'x' }, exec());
  const astra = env.asked[0].questions[0].options.find((o) => o.label === 'GPT-6.3 Astra');
  assert.match(astra.description, /价格：\$1 输入 \/ \$2 输出/);
  assert.ok(!astra.description.includes('$8 输入'));
});

test('gpt_design_delegate default options also fold legacy models', async () => {
  const env = setup({
    fetchImpl: makeFetcher([]),
    answer: { answers: [{ id: 'gpt-designer-consent', selected: ['不调用 GPT 设计师'] }] },
  });
  await env.tools.get('gpt_design_delegate').execute({ task: '做三版方案' }, exec());
  const labels = env.asked[0].questions[0].options.map((o) => o.label);
  assert.deepEqual(labels, ['GPT-6.3 Astra', 'GPT-6.2 Sol', '由智能体自行选择', '不调用 GPT 设计师']);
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


test('gpt_design_asset 保存模型返回的 SVG 到指定路径并返回摘要', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gpt-asset-'));
  try {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
    const fetchImpl = makeFetcher([jsonResponse({ choices: [{ message: { content: '```svg\n' + svg + '\n```' } }] })]);
    const env = setup({ fetchImpl, cwd: dir, answer: { answers: [{ id: 'gpt-designer-consent', selected: ['GPT-6.3 Astra'] }] } });
    const out = await env.tools.get('gpt_design_asset').execute({ prompt: '一个喇叭图标', output_path: 'out/icon.svg' }, exec());
    assert.match(out, /设计资产已生成/);
    assert.match(out, /viewBox=0 0 24 24/);
    assert.equal(env.asked.length, 1);
    const saved = await readFile(join(dir, 'out', 'icon.svg'), 'utf8');
    assert.equal(saved.trim(), svg);
    const body = JSON.parse(fetchImpl.calls[0].options.body);
    assert.match(body.messages[0].content, /SVG/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('gpt_design_asset 拒绝含脚本的 SVG 且不写文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gpt-asset-'));
  try {
    const bad = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>alert(1)</script></svg>';
    const fetchImpl = makeFetcher([jsonResponse({ choices: [{ message: { content: bad } }] })]);
    const env = setup({ fetchImpl, cwd: dir, answer: { answers: [{ id: 'gpt-designer-consent', selected: ['GPT-6.3 Astra'] }] } });
    await assert.rejects(() => env.tools.get('gpt_design_asset').execute({ prompt: '图标', output_path: 'bad.svg' }, exec()), /未通过校验/);
    await assert.rejects(() => readFile(join(dir, 'bad.svg'), 'utf8'), { code: 'ENOENT' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('gpt_design_asset 不静默覆盖已存在的文件，同意前先报错', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gpt-asset-'));
  try {
    await writeFile(join(dir, 'exist.svg'), 'old', 'utf8');
    const fetchImpl = makeFetcher([]);
    const env = setup({ fetchImpl, cwd: dir, answer: { answers: [{ id: 'gpt-designer-consent', selected: ['GPT-6.3 Astra'] }] } });
    await assert.rejects(() => env.tools.get('gpt_design_asset').execute({ prompt: '图标', output_path: 'exist.svg' }, exec()), /已存在/);
    assert.equal(env.asked.length, 0);
    assert.equal(await readFile(join(dir, 'exist.svg'), 'utf8'), 'old');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('skill provider is registered as a factory (DSH registerProvider(create))', () => {
  const env = setup();
  assert.equal(env.registeredSkills.length, 1);
  assert.equal(env.registeredSkills[0].name, 'gpt-designer');
});
