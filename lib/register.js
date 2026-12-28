/**
 * GPT 设计师 —— DSH 插件工具层（2026-12-28）。
 *
 * 工具：
 *  - gpt_designer_models   实时拉 OpenAI 模型列表（created 排序 + 擅长说明）给主 session 初筛
 *  - gpt_design            直连 OpenAI chat/completions 做 UI/UX 设计（文本 + 截图/文件）
 *  - gpt_design_delegate   先征得同意，再起一个 DSH 子代理（openai provider）做多步设计任务
 *
 * 同意流程与 dsh-gemini-api 同构：确认框选模型；用户自答（不是选项）→ 交主 session
 * 分析 → 带 confirmed:true 再弹「确认执行」框 → 确认后才发送。
 */
import { randomUUID } from 'node:crypto';
import { createOpenAIClient } from './openai-api.js';
import { inspectFiles } from './files.js';
import { agentChoice, buildConsentQuestion, interpretConsent } from './consent.js';
import { modelLabel, modelNote } from './config.js';

const CONSENT_WAIT_MS = 120_000;
const STRING_OUTPUT = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value ?? '') }],
};

function preview(text, max = 400) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : `${s.slice(0, max)}…`;
}

function modelChoices(config, preferred) {
  const ids = [preferred, ...config.allowedModels.filter((id) => id !== preferred)];
  return ids.map((id) => ({ value: id, label: modelLabel(id), description: modelNote(id) ?? '' }));
}

function isSubagentAgent(agent) {
  const header = agent?.session?.header;
  const depth = Number(header?.delegationDepth ?? agent?.delegationDepth ?? 0);
  if (Number.isFinite(depth) && depth > 0) return true;
  return header?.origin === 'subagent';
}

function buildDelegatePrompt({ task, files, model }) {
  const fileBlock = files.length === 0
    ? '（没有附文件）'
    : files.map((f) => `- ${f.absolutePath}（${f.mimeType}，${f.size} 字节）`).join('\n');
  return [
    `你是被主代理委派来处理 UI/UX 设计任务的子代理（模型：openai/${model}）。`,
    '用户已经批准了这次调用以及下面列出的文件发往 OpenAI；你不需要再向用户提问。',
    '',
    '任务：',
    task,
    '',
    '可用文件（绝对路径）：',
    fileBlock,
    '',
    '你可以使用的工具：gpt_design（直接调 OpenAI 做设计分析）、read_image、read/write/edit/bash 等常规工具。',
    '要求：先确认文件存在；不要编造截图里没有的内容；最后一条消息给出完整、可实施的设计结果（含取舍与下一步），有文件产出就列绝对路径。',
  ].join('\n');
}

function extractTextBlocks(blocks) {
  if (!Array.isArray(blocks)) return '';
  return blocks.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n').trim();
}

function analyzeFirstMessage(tool, heard) {
  return `用户没有从选项里选，而是自己回答：「${heard}」。这还不是同意。\n`
    + '请主 session 先分析这条回答（它想要什么、要不要换模型或缩小范围；可以先调用 gpt_designer_models 看实时模型列表）。\n'
    + `若分析后决定继续：重新调用 ${tool} 并带 confirmed: true（可以同时改 model / candidates），会再弹一次「确认执行」框；用户确认后才真正发送。\n`
    + '不想继续就不要调用。';
}

function declinedMessage(reason, heard) {
  if (reason === 'pending') return '等待用户选择超时（120 秒），本次没有调用 OpenAI，也没有发送任何文件。问题可能仍留在界面上；需要时请重新发起。';
  if (reason === 'subagent-unapproved') return '这个子代理不是经用户同意的 gpt_design_delegate 启动的，不能调用 OpenAI；没有发送任何文件。';
  const note = typeof heard === 'string' && heard.trim() !== '' ? `（你答的是：${heard.trim().slice(0, 120)}）` : '';
  return `用户没有同意调用 GPT 设计师（${reason}）${note}。没有发送任何文件；继续使用当前模型处理，不要擅自重试同一请求。`;
}

async function consentIfNeeded(ctx, exec, { action, target, files, choices, approvedSubagents }) {
  if (isSubagentAgent(exec.agent)) {
    const id = typeof exec.agent?.id === 'string' ? exec.agent.id : null;
    if (id !== null && approvedSubagents?.has(id)) return { accepted: true };
    return { accepted: false, reason: 'subagent-unapproved' };
  }
  const question = buildConsentQuestion({ action, target, files, choices });
  const request = {
    questions: [question],
    ...(exec.agent === undefined ? {} : { agent: exec.agent }),
    signal: exec.signal,
  };
  let answer;
  if (typeof ctx.userQuestions.askTimed === 'function' && typeof exec.callId === 'string') {
    const result = await ctx.userQuestions.askTimed(request, exec.callId, CONSENT_WAIT_MS);
    if (result && result.pending === true) return { accepted: false, reason: 'pending' };
    answer = result;
  } else {
    answer = await ctx.userQuestions.ask(request);
  }
  const verdict = interpretConsent(answer, choices);
  if (verdict.decision !== 'accept') {
    if (verdict.reason === 'unrecognized-answer' && typeof verdict.heard === 'string' && verdict.heard.trim() !== '') {
      return { accepted: false, reason: 'analyze-first', heard: verdict.heard };
    }
    return { accepted: false, reason: verdict.reason, heard: verdict.heard };
  }
  return { accepted: true, value: verdict.value };
}

function fileBytesOf(files) {
  return files.reduce((sum, f) => sum + (Number.isFinite(f.size) ? f.size : 0), 0);
}

const NON_CHAT = /(?:embedding|tts|whisper|dall-e|davinci|babbage|moderation|realtime|audio|image|search|transcribe)/i;

function formatModels(list) {
  const chat = list
    .filter((m) => !NON_CHAT.test(m.id))
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
  const lines = ['OpenAI 实时模型列表（按 created 新→旧；带擅长说明）：', ''];
  for (const m of chat.slice(0, 30)) {
    const note = modelNote(m.id);
    lines.push(`- ${m.id}${note ? `：${note}` : ''}`);
  }
  lines.push('');
  lines.push('用法：把初筛后的 id 列表作为 candidates 传给 gpt_design / gpt_design_delegate。');
  return lines.join('\n');
}

export function registerGptDesigner(ctx, config, { defineTool, credentialRef, resolveCredentialRef, fetchImpl = globalThis.fetch, sleep } = {}) {
  const approvedSubagents = new Set();
  const makeClient = () => createOpenAIClient({
    apiBase: config.apiBase,
    resolveApiKey: async () => {
      const ref = credentialRef(config.apiKeyEnv);
      const value = typeof resolveCredentialRef === 'function'
        ? await resolveCredentialRef(ctx, ref)
        : (await ctx.credentials.resolve(ref))?.value;
      if (typeof value !== 'string' || value === '') throw new Error(`缺少 OpenAI API 凭据 ${config.apiKeyEnv}（请在 DSH 凭据里配置）。`);
      return value;
    },
    fetchImpl,
    sleep,
    retry: config.retry,
  });
  let client = makeClient();
  if (typeof ctx.on === 'function') ctx.on('loader/volatile-update', () => { client = makeClient(); });

  ctx.tools.register(defineTool({
    name: 'gpt_designer_models',
    description: '实时拉取 OpenAI 模型列表（按 created 新→旧，带擅长说明），用于主 session 初筛：把选出的 id 作为 candidates 传给 gpt_design / gpt_design_delegate。',
    parameters: {},
    output: STRING_OUTPUT,
    timeoutMs: 60_000,
    async execute() {
      try {
        return formatModels(await client.listModels());
      } catch (error) {
        return `实时模型列表拉取失败：${error instanceof Error ? error.message : String(error)}。静态备选：${config.allowedModels.join(', ')}。`;
      }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'gpt_design',
    description: '请 OpenAI 的 GPT 设计师（默认 gpt-6.3-astra）做 UI/UX 设计：给设计简报 + 截图/文件，返回设计判断、具体方案与下一步。调用前会弹确认框（选模型/同意）。',
    parameters: {
      prompt: { type: 'string', required: true, description: '给 GPT 设计师的完整设计简报/任务。' },
      files: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, properties: { path: { type: 'string', required: true }, mime_type: { type: 'string' } } },
      },
      model: { type: 'string', description: `模型 id；默认 ${config.defaultModel}；可用 gpt_designer_models 的实时列表。` },
      candidates: { type: 'array', items: { type: 'string' }, description: '主 session 初筛后的模型 id 列表（进确认框选项）。' },
      confirmed: { type: 'boolean', description: '用户自答经主 session 分析后，设为 true 再弹一次「确认执行」框。' },
    },
    output: STRING_OUTPUT,
    timeoutMs: config.timeouts.design,
    async execute(args, exec) {
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal);
      const files = await inspectFiles(args.files, cwd);
      const requested = typeof args.model === 'string' && args.model.trim() !== '' ? args.model.trim() : config.defaultModel;
      const confirmed = args.confirmed === true;
      const choices = confirmed
        ? [{ value: requested, label: '确认执行', description: `模型 ${requested}；用户确认后才发送` }]
        : [...modelChoices(config, requested), agentChoice(requested)];
      const verdict = await consentIfNeeded(ctx, exec, {
        action: `${confirmed ? '最终确认 · ' : ''}用 GPT 设计师做设计：${preview(args.prompt)}`,
        target: `${confirmed ? '最终确认 · ' : ''}OpenAI（GPT 设计师）`,
        files,
        choices,
        approvedSubagents,
      });
      if (!verdict.accepted) {
        if (verdict.reason === 'analyze-first') return analyzeFirstMessage('gpt_design', verdict.heard);
        return declinedMessage(verdict.reason, verdict.heard);
      }
      const model = typeof verdict.value === 'string' && verdict.value !== '' ? verdict.value : requested;
      const result = await client.chatDesign({ model, prompt: args.prompt, files, maxInlineBytes: config.maxInlineBytes, signal: exec.signal });
      return `GPT 设计师（${result.model}）的设计：\n${result.text}`;
    },
  }));

  ctx.tools.register(defineTool({
    name: 'gpt_design_delegate',
    description: '先征得用户同意，再起一个 DSH 子代理（openai provider，默认 gpt-6.3-astra）做多步 UI/UX 设计任务（看截图、迭代方案、写文件）。子代理继承本预设，可用 gpt_design。',
    parameters: {
      task: { type: 'string', required: true, description: '交给子代理的完整设计任务。' },
      files: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, properties: { path: { type: 'string', required: true }, mime_type: { type: 'string' } } },
      },
      model: { type: 'string', description: `子代理用模型；默认 ${config.defaultModel}。` },
      candidates: { type: 'array', items: { type: 'string' }, description: '主 session 初筛后的模型 id 列表。' },
      confirmed: { type: 'boolean', description: '用户自答经主 session 分析后，设为 true 再弹一次「确认执行」框。' },
    },
    output: STRING_OUTPUT,
    timeoutMs: config.timeouts.delegate,
    async execute(args, exec) {
      if (isSubagentAgent(exec.agent)) throw new Error('子代理不能再委派子代理；请直接用 gpt_design 或其它工具。');
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal);
      const files = await inspectFiles(args.files, cwd);
      const requested = typeof args.model === 'string' && args.model.trim() !== '' ? args.model.trim() : config.defaultModel;
      const confirmed = args.confirmed === true;
      const choices = confirmed
        ? [{ value: requested, label: '确认执行', description: `模型 ${requested}；用户确认后才启动子代理` }]
        : [...modelChoices(config, requested), agentChoice(requested)];
      const verdict = await consentIfNeeded(ctx, exec, {
        action: `${confirmed ? '最终确认 · ' : ''}委派 GPT 设计师子代理：${preview(args.task)}`,
        target: `${confirmed ? '最终确认 · ' : ''}OpenAI 子代理（GPT 设计师）`,
        files,
        choices,
        approvedSubagents,
      });
      if (!verdict.accepted) {
        if (verdict.reason === 'analyze-first') return analyzeFirstMessage('gpt_design_delegate', verdict.heard);
        return declinedMessage(verdict.reason, verdict.heard);
      }
      const model = typeof verdict.value === 'string' && verdict.value !== '' ? verdict.value : requested;
      const prompt = buildDelegatePrompt({ task: args.task, files, model });
      const childId = randomUUID();
      approvedSubagents.add(childId);
      const cancelled = new Error('GPT 设计师子代理已取消（调用被中止）。');
      cancelled.code = 'ABORTED';
      let rejectAbort;
      const abortPromise = new Promise((_, reject) => { rejectAbort = reject; });
      const onAbort = () => rejectAbort(cancelled);
      if (exec.signal?.aborted) onAbort();
      else exec.signal?.addEventListener('abort', onAbort, { once: true });
      let activation;
      let result;
      try {
        if (exec.signal?.aborted) throw cancelled;
        activation = await ctx.subagents.startActivation({
          provider: 'spawn',
          label: 'gpt-designer-delegate',
          childId,
          prompt: [{ type: 'text', text: prompt }],
          parent: exec.agent,
          signal: exec.signal,
          delivery: 'caller',
          agentOptions: { provider: config.provider, model, reasoningEffort: 'high' },
          cwd,
        });
        result = await Promise.race([activation.result, abortPromise]);
      } finally {
        exec.signal?.removeEventListener('abort', onAbort);
        if (activation !== undefined) {
          try { await activation.dispose(); } catch { /* already released */ }
        }
        approvedSubagents.delete(childId);
      }
      const text = extractTextBlocks(result.output);
      const stopNote = result.stopReason === 'completed' ? '' : `\n（子代理停止原因：${result.stopReason}）`;
      return `GPT 设计师子代理（${model}）的结果：\n${text || '（没有文本输出）'}${stopNote}`;
    },
  }));
}
