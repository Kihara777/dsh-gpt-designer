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
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { ASSET_SYSTEM, assetSlug, checkSvg, extractSvg, svgCommentary, svgSummary } from './asset.js';
import { createOpenAIClient } from './openai-api.js';
import { inspectFiles } from './files.js';
import { agentChoice, buildConsentQuestion, interpretConsent } from './consent.js';
import {
  MODEL_STATUS,
  PRICE_UNKNOWN,
  PRICING_SOURCE_URL,
  PRICING_VERIFIED_AT,
  SERIES_NOTE,
  formatModelPrice,
  isRecommended,
  modelDescription,
  modelInfo,
  modelLabel,
} from './config.js';

const CONSENT_WAIT_MS = 120_000;
const MAX_LISTED_MODELS = 30;
const STRING_OUTPUT = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value ?? '') }],
};

function preview(text, max = 400) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : `${s.slice(0, max)}…`;
}

function dedupeIds(list) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const s = typeof item === 'string' ? item.trim() : '';
    if (s === '' || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

/**
 * 确认框里展示哪些模型 id：
 * - 显式 candidates：原样保留（含过时/不适用，选项说明里标注）——不静默丢掉显式请求；
 * - 显式 model：保留它 + allowedModels 里的当前代推荐；
 * - 都没传：只列 allowedModels 里的当前代/官方推荐，过时模型默认折叠；
 * - allowedModels 全是过时模型时回退为全列（每项仍会标注过时，避免空确认框）。
 */
function selectCandidateIds(config, { preferred, candidates, explicitModel = false } = {}) {
  const explicitCandidates = dedupeIds(candidates);
  if (explicitCandidates.length > 0) {
    return dedupeIds([...(explicitModel ? [preferred] : []), ...explicitCandidates]);
  }
  const allowed = dedupeIds(config.allowedModels);
  if (explicitModel) {
    return dedupeIds([preferred, ...allowed.filter((id) => isRecommended(id))]);
  }
  const recommended = allowed.filter((id) => isRecommended(id));
  if (recommended.length > 0) {
    return dedupeIds([...(isRecommended(preferred) ? [preferred] : []), ...recommended]);
  }
  return dedupeIds([...(preferred ? [preferred] : []), ...allowed]);
}

function modelChoices(config, { preferred, candidates, explicitModel = false }) {
  const ids = selectCandidateIds(config, { preferred, candidates, explicitModel });
  return ids.map((id) => ({
    value: id,
    label: modelLabel(id),
    description: modelDescription(id, config.modelPricing),
  }));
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

const GROUP_TITLES = Object.freeze({
  [MODEL_STATUS.CURRENT]: '推荐（当前代 / 官方推荐——可进 candidates）',
  [MODEL_STATUS.LEGACY]: '过时（旧代，默认折叠——除非任务明确要旧模型或更低的成本）',
  [MODEL_STATUS.UNSUITABLE]: '不适用于本任务（默认折叠）',
  [MODEL_STATUS.UNREGISTERED]: '未登记（默认折叠——先核实能力与价格）',
});

function formatModels(list, pricing) {
  const chat = list
    .filter((m) => !NON_CHAT.test(m.id))
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
  const shown = chat.slice(0, MAX_LISTED_MODELS);
  const groups = new Map([
    [MODEL_STATUS.CURRENT, []],
    [MODEL_STATUS.LEGACY, []],
    [MODEL_STATUS.UNSUITABLE, []],
    [MODEL_STATUS.UNREGISTERED, []],
  ]);
  for (const m of shown) {
    const info = modelInfo(m.id);
    const bucket = groups.get(info.status) ?? groups.get(MODEL_STATUS.UNREGISTERED);
    bucket.push(m);
  }
  const lines = [
    `OpenAI 实时模型列表（按 created 新→旧；价格单位 USD / 每百万 token，来源：OpenAI 官方定价页 ${PRICING_SOURCE_URL}，${PRICING_VERIFIED_AT} 查得）：`,
  ];
  for (const status of [MODEL_STATUS.CURRENT, MODEL_STATUS.LEGACY, MODEL_STATUS.UNSUITABLE, MODEL_STATUS.UNREGISTERED]) {
    const rows = groups.get(status);
    if (rows.length === 0) continue;
    lines.push('', `## ${GROUP_TITLES[status]}`);
    for (const m of rows) {
      const info = modelInfo(m.id);
      const price = formatModelPrice(m.id, pricing);
      const priceText = price === PRICE_UNKNOWN ? PRICE_UNKNOWN : `价格：${price}`;
      lines.push(`- ${m.id}：${info.note}。${priceText}`);
    }
  }
  if (chat.length > shown.length) {
    lines.push('', `（只显示 created 最新的 ${MAX_LISTED_MODELS} 个模型，实时列表共 ${chat.length} 个）`);
  }
  lines.push('');
  lines.push('用法（主 session 必读）：先按本次设计任务折叠掉「过时（旧代）」「不适用于本任务（live / healthcare / 滚动别名 / 日期快照）」和「未登记」的模型，只把合适的 1–3 个 id 作为 candidates 传给 gpt_design / gpt_design_delegate（别把所有模型都塞给用户）。确认框的选项说明已含特色与花销，对模型一无所知的用户也能选。');
  lines.push(`说明：${SERIES_NOTE}；上面对各模型的定位只写官方文档可查的依据，查不到的价格/能力如实标未知。`);
  lines.push(`价格来源：OpenAI 官方定价页 ${PRICING_SOURCE_URL}（${PRICING_VERIFIED_AT} 查得）；未登记的以 OpenAI 官方价目为准；可在插件配置 modelPricing 覆盖价格表。`);
  return lines.join('\n');
}

export function registerGptDesigner(ctx, config, { defineTool, credentialRef, resolveCredentialRef, fetchImpl = globalThis.fetch, sleep, skillProvider } = {}) {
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
    description: '实时拉取 OpenAI 模型列表，按「推荐（当前代/官方推荐）」「过时（旧代）」「不适用于本任务（live / healthcare / 滚动别名 / 日期快照）」「未登记」分组，附定位与价格（USD/百万 token，来源见输出）。主 session 先按本次设计任务折叠掉过时与不能满足需求的模型，只把合适的 1–3 个 id 作为 candidates 传给 gpt_design / gpt_design_delegate。',
    parameters: {},
    output: STRING_OUTPUT,
    timeoutMs: 60_000,
    async execute() {
      try {
        return formatModels(await client.listModels(), config.modelPricing);
      } catch (error) {
        const recommended = config.allowedModels.filter((id) => isRecommended(id));
        const fallback = recommended.length > 0 ? recommended : config.allowedModels;
        return `实时模型列表拉取失败：${error instanceof Error ? error.message : String(error)}。静态备选（已按当前代推荐过滤，过时模型默认折叠）：${fallback.join(', ')}。`;
      }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'gpt_design',
    description: `请 OpenAI 的 GPT 设计师（默认 ${config.defaultModel}）做 UI/UX 设计：给设计简报 + 截图/文件，返回设计判断、具体方案与下一步。调用前会弹确认框（选模型/同意）；选项说明含模型特色与花销（过时模型标注「过时·不推荐」），对模型一无所知的用户也能选。`,
    parameters: {
      prompt: { type: 'string', required: true, description: '给 GPT 设计师的完整设计简报/任务。' },
      files: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, properties: { path: { type: 'string', required: true }, mime_type: { type: 'string' } } },
      },
      model: { type: 'string', description: `模型 id；默认 ${config.defaultModel}；可用 gpt_designer_models 的实时列表。显式传入的过时模型会保留在确认框但标注「过时」。` },
      candidates: { type: 'array', items: { type: 'string' }, description: '主 session 已折叠过时或不能满足本次需求模型后的候选 id 列表（建议 1–3 个；每个都进确认框选项，说明含特色与价格）。未传时确认框只列当前代推荐模型（过时模型默认折叠）；显式传入的过时/不适用模型会保留并标注。' },
      confirmed: { type: 'boolean', description: '用户自答经主 session 分析后，设为 true 再弹一次「确认执行」框。' },
    },
    output: STRING_OUTPUT,
    timeoutMs: config.timeouts.design,
    async execute(args, exec) {
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal);
      const files = await inspectFiles(args.files, cwd);
      const explicitModel = typeof args.model === 'string' && args.model.trim() !== '';
      const requested = explicitModel ? args.model.trim() : config.defaultModel;
      const confirmed = args.confirmed === true;
      const choices = confirmed
        ? [{ value: requested, label: '确认执行', description: `模型 ${requested}；用户确认后才发送` }]
        : [...modelChoices(config, { preferred: requested, candidates: args.candidates, explicitModel }), agentChoice(requested)];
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
    name: 'gpt_design_asset',
    description: `请 OpenAI 的 GPT 设计师生成 / 修改一个 SVG 设计资产（矢量图标、icon、线条简图、标志等），并保存为 .svg 文件。调用前会弹确认框（选模型/同意，流程同 gpt_design）；prompt 写设计简报（尺寸/viewBox/风格/颜色），可附 files（参考照片、现有 SVG 等）。默认保存到 <cwd>/${config.assetDir}/<slug>-<时间>.svg，也可用 output_path 指定；默认不覆盖已有文件（allow_overwrite: true 才覆盖）。返回文件绝对路径、viewBox 摘要与模型说明。`,
    parameters: {
      prompt: { type: 'string', required: true, description: '设计简报：要什么图标/简图、viewBox 或尺寸、风格、颜色约束、要参照的文件等。' },
      files: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, properties: { path: { type: 'string', required: true }, mime_type: { type: 'string' } } },
      },
      output_path: { type: 'string', description: '保存路径（相对会话 cwd 或绝对），不以 .svg 结尾会自动补上；省略时保存到 <cwd>/design-assets/ 下自动命名。' },
      allow_overwrite: { type: 'boolean', description: '允许覆盖已存在的 output_path（默认 false，不静默覆盖）。' },
      model: { type: 'string', description: `模型 id；默认 ${config.defaultModel}；可用 gpt_designer_models 的实时列表。` },
      candidates: { type: 'array', items: { type: 'string' }, description: '主 session 已折叠过时或不能满足本次需求模型后的候选 id 列表（建议 1–3 个）。' },
      confirmed: { type: 'boolean', description: '用户自答经主 session 分析后，设为 true 再弹一次「确认执行」框。' },
    },
    output: STRING_OUTPUT,
    timeoutMs: config.timeouts.asset,
    async execute(args, exec) {
      const promptText = String(args.prompt ?? '').trim();
      if (promptText === '') throw new Error('prompt 不能为空：请写清要设计的资产（图标/简图/标志等）和风格要求。');
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal);
      const files = await inspectFiles(args.files, cwd);
      const explicitModel = typeof args.model === 'string' && args.model.trim() !== '';
      const requested = explicitModel ? args.model.trim() : config.defaultModel;
      const confirmed = args.confirmed === true;
      const givenPath = typeof args.output_path === 'string' && args.output_path.trim() !== '' ? args.output_path.trim() : '';
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 13);
      const autoName = `${assetSlug(promptText)}-${stamp}.svg`;
      const rawTarget = givenPath === '' ? join(cwd, config.assetDir, autoName) : resolve(cwd, givenPath);
      const targetPath = rawTarget.toLowerCase().endsWith('.svg') ? rawTarget : `${rawTarget}.svg`;
      if (args.allow_overwrite !== true) {
        let exists = false;
        try { await stat(targetPath); exists = true; } catch (error) { if (error?.code !== 'ENOENT') throw error; }
        if (exists) throw new Error(`目标文件已存在：${targetPath}（要覆盖请传 allow_overwrite: true，或换一个 output_path）`);
      }
      const choices = confirmed
        ? [{ value: requested, label: '确认执行', description: `模型 ${requested}；生成并写入 ${targetPath}` }]
        : [...modelChoices(config, { preferred: requested, candidates: args.candidates, explicitModel }), agentChoice(requested)];
      const verdict = await consentIfNeeded(ctx, exec, {
        action: `${confirmed ? '最终确认 · ' : ''}用 GPT 设计师设计资产：${preview(promptText)}（→ ${targetPath}）`,
        target: `${confirmed ? '最终确认 · ' : ''}OpenAI（GPT 设计师 · 设计资产）`,
        files,
        choices,
        approvedSubagents,
      });
      if (!verdict.accepted) {
        if (verdict.reason === 'analyze-first') return analyzeFirstMessage('gpt_design_asset', verdict.heard);
        return declinedMessage(verdict.reason, verdict.heard);
      }
      const model = typeof verdict.value === 'string' && verdict.value !== '' ? verdict.value : requested;
      const prompt = [
        '请设计一个可直接使用的 SVG 设计资产，只输出 SVG 源码（<svg ...>…</svg>），不要解释文字。',
        '',
        '设计简报：',
        promptText,
      ].join('\n');
      const result = await client.chatDesign({ model, prompt, files, maxInlineBytes: config.maxInlineBytes, signal: exec.signal, system: ASSET_SYSTEM });
      const svg = extractSvg(result.text);
      if (svg === null) throw new Error(`GPT 设计师（${model}）没有返回可用的 SVG（缺少 <svg>…</svg>）。原始回复：${preview(result.text, 600)}`);
      const check = checkSvg(svg);
      if (!check.ok) throw new Error(`GPT 设计师（${model}）返回的 SVG 未通过校验：${check.error}。原始回复：${preview(result.text, 600)}`);
      await mkdir(dirname(targetPath), { recursive: true });
      await writeFile(targetPath, `${svg}\n`, 'utf8');
      const info = await stat(targetPath);
      const summary = svgSummary(svg);
      const note = svgCommentary(result.text);
      const lines = [
        `GPT 设计师（${result.model}）的设计资产已生成：`,
        `- 文件：${targetPath}（${info.size} 字节，SVG）`,
        ...(summary === '' ? [] : [`- 摘要：${summary}`]),
        ...(note === '' ? [] : [`- 说明：${note}`]),
      ];
      return lines.join('\n');
    },
  }));

  ctx.tools.register(defineTool({
    name: 'gpt_design_delegate',
    description: `先征得用户同意，再起一个 DSH 子代理（openai provider，默认 ${config.defaultModel}）做多步 UI/UX 设计任务（看截图、迭代方案、写文件）。子代理继承本预设，可用 gpt_design。确认框选项说明含模型特色与花销（过时模型标注「过时·不推荐」）。`,
    parameters: {
      task: { type: 'string', required: true, description: '交给子代理的完整设计任务。' },
      files: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, properties: { path: { type: 'string', required: true }, mime_type: { type: 'string' } } },
      },
      model: { type: 'string', description: `子代理用模型；默认 ${config.defaultModel}；可用 gpt_designer_models 的实时列表。显式传入的过时模型会保留在确认框但标注「过时」。` },
      candidates: { type: 'array', items: { type: 'string' }, description: '主 session 已折叠过时或不能满足本次需求模型后的候选 id 列表（建议 1–3 个；每个都进确认框选项，说明含特色与价格）。未传时确认框只列当前代推荐模型（过时模型默认折叠）；显式传入的过时/不适用模型会保留并标注。' },
      confirmed: { type: 'boolean', description: '用户自答经主 session 分析后，设为 true 再弹一次「确认执行」框。' },
    },
    output: STRING_OUTPUT,
    timeoutMs: config.timeouts.delegate,
    async execute(args, exec) {
      if (isSubagentAgent(exec.agent)) throw new Error('子代理不能再委派子代理；请直接用 gpt_design 或其它工具。');
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal);
      const files = await inspectFiles(args.files, cwd);
      const explicitModel = typeof args.model === 'string' && args.model.trim() !== '';
      const requested = explicitModel ? args.model.trim() : config.defaultModel;
      const confirmed = args.confirmed === true;
      const choices = confirmed
        ? [{ value: requested, label: '确认执行', description: `模型 ${requested}；用户确认后才启动子代理` }]
        : [...modelChoices(config, { preferred: requested, candidates: args.candidates, explicitModel }), agentChoice(requested)];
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
  // DSH 的 skills.registerProvider 收的是工厂 create(control)，不是 provider 对象。
  // 2026-12-30 发现（与 dsh-fox-carrot 同一个坑）：index.js 造了 skillProvider 传进来，
  // 但这里从没解构、也没注册——内嵌技能一直没挂上。
  if (skillProvider !== undefined) ctx.skills.registerProvider(() => skillProvider);
}
