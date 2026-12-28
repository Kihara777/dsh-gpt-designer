/**
 * Configuration defaults, model catalog and pricing for dsh-gpt-designer (2026-12-28).
 *
 * 模型元数据与价格来源（2026-12-28 查得，未查到的不编造）：
 *  - OpenAI 官方定价页：https://developers.openai.com/zh-Hans/api/docs/pricing
 *  - OpenAI 官方模型页：https://developers.openai.com/api/docs/models
 *  - OpenAI 模型发布说明：https://help.openai.com/zh-hans-cn/articles/9624314-model-release-notes
 * 价格单位：USD / 每百万 token（短上下文：≤272K 输入 token）；Live 模型按分钟计费。
 * 短上下文超限规则（官方口径）：超过 272K 输入 token 时，整次请求的输入与缓存费率 ×2，输出费率 ×1.5。
 *
 * 系列定位说明：官方「如何选择模型」页只给了三条选型建议——
 *   GPT-6.3 Astra = 复杂推理与编程的旗舰；GPT-6.2 Sol = 兼顾智能与成本；
 *   GPT-6 Luna = 成本敏感、处理量大的工作负载。
 * Astra / Sol / Terra / Luna 四种命名的完整区别，官方文档本轮未查到说明，本文件不猜（标「系列定位未在插件中说明」）。
 *
 * 价格表可配置：在插件配置里传 `modelPricing`（形如
 * `{ "gpt-6.3-astra": { "input": 8, "output": 40, "note": "..." } }`）即可覆盖/补充默认表，
 * 未登记的模型显示「价格未登记，以 OpenAI 官方价目为准」。
 */

export const PRICING_SOURCE_URL = 'https://developers.openai.com/zh-Hans/api/docs/pricing';
export const MODELS_DOC_URL = 'https://developers.openai.com/api/docs/models';
export const PRICING_VERIFIED_AT = '2026-12-28';
export const PRICE_UNKNOWN = '价格未登记，以 OpenAI 官方价目为准';
export const SERIES_NOTE = '系列定位（Astra / Sol / Terra / Luna 的命名区别）未在插件中说明';

/** Model lifecycle/status for initial screening. */
export const MODEL_STATUS = Object.freeze({
  CURRENT: 'current',
  LEGACY: 'legacy',
  UNSUITABLE: 'unsuitable',
  UNREGISTERED: 'unregistered',
});

/**
 * 默认可配置价格表：USD / 每百万 token（输入/输出/缓存输入），
 * 或 Live 模型的按分钟价格（perMinute / videoPerMinute / standbyPerMinute）。
 */
export const MODEL_PRICING = Object.freeze({
  // ── 当前代 / 官方推荐 ──────────────────────────────────────────────
  'gpt-6.3-astra': {
    input: 8,
    output: 40,
    cachedInput: 0.4,
    note: '短上下文（≤272K 输入 token）；超过后输入与缓存×2、输出×1.5；30 分钟缓存写入 $10 / 12 小时 $20',
  },
  'gpt-6.2-sol': {
    input: 2,
    output: 10,
    cachedInput: 0.1,
    note: '短上下文；超过 272K 后输入 $4 / 输出 $15；30 分钟缓存写入 $2.50',
  },
  'gpt-6-luna': {
    input: 0.1,
    output: 0.5,
    cachedInput: 0.01,
    note: '短上下文；超过 272K 后输入 $0.20 / 输出 $0.75；30 分钟缓存写入 $0.125',
  },
  // ── 过时（旧代）───────────────────────────────────────────────────
  'gpt-6.2-astra': {
    input: 8,
    output: 40,
    cachedInput: 0.4,
    note: '短上下文；超过 272K 后输入与缓存×2、输出×1.5；30 分钟缓存写入 $10 / 12 小时 $20',
  },
  'gpt-6.1-sol': {
    input: 2,
    output: 10,
    cachedInput: 0.1,
    note: '短上下文；超过 272K 后输入 $4 / 输出 $15；30 分钟缓存写入 $2.50',
  },
  'gpt-6.1-terra': {
    input: 1,
    output: 5,
    cachedInput: 0.05,
    note: '短上下文；30 分钟缓存写入 $1.25；超过 272K 后输入与缓存×2、输出×1.5',
  },
  'gpt-5.6-sol': {
    input: 5,
    output: 30,
    cachedInput: 0.5,
    note: '短上下文；30 分钟缓存写入 $6.25；超过 272K 后输入×2、输出×1.5',
  },
  'gpt-5.6-terra': {
    input: 2,
    output: 12,
    cachedInput: 0.2,
    note: '短上下文；超过 272K 后输入×2、输出×1.5',
  },
  'gpt-5.6-luna': {
    input: 0.1,
    output: 0.6,
    cachedInput: 0.01,
    note: '短上下文；超过 272K 后输入 $0.20 / 输出 $0.90',
  },
  'gpt-5.5': {
    input: 2.5,
    output: 15,
    cachedInput: 0.25,
    note: '短上下文；超过 272K 后输入 $5 / 输出 $22.50、缓存 $0.50',
  },
  'gpt-5.5-pro': {
    input: 15,
    output: 90,
    note: '无长上下文档位；价格档位高',
  },
  'gpt-5.4-mini': {
    input: 0.75,
    output: 4.5,
    cachedInput: 0.075,
    note: '文本 Token 标准价；Batch API 更低',
  },
  'gpt-5.4-nano': {
    input: 0.2,
    output: 1.25,
    cachedInput: 0.02,
    note: '标准价；官方标「已弃用」（Batch API $0.10 / $0.625）',
  },
  // gpt-6-astra / gpt-6-sol 未查到官方价格：不登记（输出会用 PRICE_UNKNOWN）
  // ── 不适用于本任务（医疗配置 / 滚动别名 / 实时语音）─────────────────
  'gpt-6.3-astra-healthcare': {
    input: 8,
    output: 40,
    cachedInput: 0.4,
    note: '医疗配置短上下文；超过 272K 后输入 $16 / 输出 $60（与 gpt-6.3-astra 同档）',
  },
  'chat-latest': {
    input: 5,
    output: 30,
    cachedInput: 0.5,
    note: '滚动别名价格（模型页 2026-12-28）',
  },
  'gpt-live-1': {
    perMinute: 0.05,
    note: '语音会话按秒计费；后端模型与工具另计',
  },
  'gpt-live-1.1': {
    perMinute: 0.05,
    note: '约 $0.00083/秒',
  },
  'gpt-live-1.2': {
    perMinute: 0.05,
    videoPerMinute: 0.02,
    standbyPerMinute: 0.02,
    note: '音频会话按分钟计费；后端模型与工具另计',
  },
});

/**
 * 模型目录（覆盖 `GET /models` 实时列表里会出现的已知模型）。
 * - status: current（当前代/官方推荐，默认展示）/ legacy（过时旧代，默认折叠）/
 *           unsuitable（不适用于本对话式设计任务，默认折叠）
 * - note: 一行定位（formatModels 用）
 * - strengths: 特色/擅长什么（确认框选项说明用）
 */
export const MODEL_CHOICES = Object.freeze([
  // ── 当前代 / 官方推荐 ──────────────────────────────────────────────
  {
    id: 'gpt-6.3-astra',
    label: 'GPT-6.3 Astra',
    status: MODEL_STATUS.CURRENT,
    series: 'astra',
    note: '当前代旗舰（2026-12）· UI/UX 设计默认',
    strengths: 'OpenAI 当前旗舰（2026-12）：擅长复杂推理与编程，本插件默认的 UI/UX 设计模型；支持文本+图像输入，上下文 1.05M tokens（最大输出 128K，知识截止 2026-05-18）。适合复杂界面评审、多截图与长文档的设计分析。',
  },
  {
    id: 'gpt-6.2-sol',
    label: 'GPT-6.2 Sol',
    status: MODEL_STATUS.CURRENT,
    series: 'sol',
    note: '官方推荐的平衡档（兼顾智能与成本）· 日常设计性价比首选',
    strengths: '官方「如何选择模型」推荐的平衡档：兼顾智能与成本（日常首选，官方称适合编程与大规模运行智能体）；支持文本+图像输入，上下文 1.05M tokens（最大输出 128K，知识截止 2026-06-01）。适合常规 UI/UX 设计任务、性价比优先。' + `（${SERIES_NOTE}。）`,
  },
  {
    id: 'gpt-6-luna',
    label: 'GPT-6 Luna',
    status: MODEL_STATUS.CURRENT,
    series: 'luna',
    note: '官方推荐的经济档（成本敏感 / 大批量）',
    strengths: '官方「如何选择模型」推荐的经济档：成本敏感、处理量大的工作负载（模型目录标注支持文本+图像输入，上下文 1.05M）；价格最低档。适合简单/批量的设计初筛；复杂设计仍建议 Astra 或 Sol。' + `（${SERIES_NOTE}。）`,
  },

  // ── 过时（旧代，默认折叠）─────────────────────────────────────────
  {
    id: 'gpt-6.2-astra',
    label: 'GPT-6.2 Astra',
    status: MODEL_STATUS.LEGACY,
    series: 'astra',
    note: '上一代 Astra（被 6.3 Astra 取代；价格与 6.3 相同，无价差优势）',
    strengths: '上一代旗舰 Astra：支持文本+图像输入，上下文 1.05M tokens（最大输出 128K，知识截止 2026-05-18）；价格与 6.3 Astra 同档，已被 6.3 Astra 取代。',
  },
  {
    id: 'gpt-6.1-sol',
    label: 'GPT-6.1 Sol',
    status: MODEL_STATUS.LEGACY,
    series: 'sol',
    note: '较早一代 Sol（6.1 代；与 6.2 Sol 同价但代际更旧）',
    strengths: '较早一代 Sol（6.1）：支持文本+图像输入，上下文 1.05M tokens（最大输出 128K，知识截止 2026-04-30）；价格与 6.2 Sol 同档，已被 6.2 Sol 取代。',
  },
  {
    id: 'gpt-6.1-terra',
    label: 'GPT-6.1 Terra',
    status: MODEL_STATUS.LEGACY,
    series: 'terra',
    note: '较早一代 Terra（6.1 代；更便宜但旧代）',
    strengths: `较早一代 Terra（6.1）：官方未给出面向选型的定位描述（${SERIES_NOTE}）；价格低于 Astra/Sol 但高于 Luna，属旧代。`,
  },
  {
    id: 'gpt-5.6-sol',
    label: 'GPT-5.6 Sol',
    status: MODEL_STATUS.LEGACY,
    series: 'sol',
    note: '旧代 5.6 Sol（价格 $5/$30，比现役 Sol 贵）',
    strengths: '旧代 GPT-5.6 Sol：价格 $5 输入 / $30 输出（比现役 Sol 贵）。OpenAI 发布说明 2026-12-23 提到 GPT-5.6 Sol/Terra 在 ChatGPT 产品中退役（这不等于 API 关闭日期，以官方 deprecations 页为准）。',
  },
  {
    id: 'gpt-5.6-terra',
    label: 'GPT-5.6 Terra',
    status: MODEL_STATUS.LEGACY,
    series: 'terra',
    note: '旧代 5.6 Terra',
    strengths: `旧代 GPT-5.6 Terra：官方未给出面向选型的定位描述（${SERIES_NOTE}）。OpenAI 发布说明 2026-12-23 提到它在 ChatGPT 产品中退役（以官方 deprecations 页为准）。`,
  },
  {
    id: 'gpt-5.6-luna',
    label: 'GPT-5.6 Luna',
    status: MODEL_STATUS.LEGACY,
    series: 'luna',
    note: '旧代 5.6 Luna',
    strengths: '旧代 GPT-5.6 Luna：经济档旧代；发布说明称它仍在 ChatGPT 的 Work 与 Codex 中可用。',
  },
  {
    id: 'gpt-5.5',
    label: 'GPT-5.5',
    status: MODEL_STATUS.LEGACY,
    series: 'other',
    note: '旧代 5.5',
    strengths: '旧代 GPT-5.5：已被 6.x 取代，默认折叠。',
  },
  {
    id: 'gpt-5.5-pro',
    label: 'GPT-5.5 Pro',
    status: MODEL_STATUS.LEGACY,
    series: 'other',
    note: '旧代 5.5 Pro（高价档 $15/$90）',
    strengths: '旧代 GPT-5.5 Pro：高价档，已被 6.x 取代，默认折叠。',
  },
  {
    id: 'gpt-5.4-mini',
    label: 'GPT-5.4 Mini',
    status: MODEL_STATUS.LEGACY,
    series: 'other',
    note: '旧代 5.4 mini（上下文 400K，旧代）',
    strengths: '旧代 GPT-5.4 Mini：上下文 400K tokens、最大输出 128K、知识截止 2025-08-31；已被 6.x 取代。',
  },
  {
    id: 'gpt-5.4-nano',
    label: 'GPT-5.4 Nano',
    status: MODEL_STATUS.LEGACY,
    series: 'other',
    note: '旧代 5.4 nano（官方标已弃用）',
    strengths: '旧代 GPT-5.4 Nano：官方模型页标注「已弃用」（deprecated），已由更新代际取代。',
  },
  {
    id: 'gpt-6-astra',
    label: 'GPT-6 Astra',
    status: MODEL_STATUS.LEGACY,
    series: 'astra',
    note: '初代 GPT-6 Astra（旧代）',
    strengths: '初代 GPT-6 Astra：已被 6.2 / 6.3 Astra 取代，默认折叠。',
  },
  {
    id: 'gpt-6-sol',
    label: 'GPT-6 Sol',
    status: MODEL_STATUS.LEGACY,
    series: 'sol',
    note: '初代 GPT-6 Sol（旧代）',
    strengths: '初代 GPT-6 Sol：已被后续 Sol 代际取代，默认折叠。',
  },

  // ── 不适用于本任务（默认折叠）─────────────────────────────────────
  {
    id: 'chat-latest',
    label: 'Chat Latest',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'alias',
    note: '滚动别名（始终指向最新 chat 模型，版本会漂移）',
    strengths: '滚动别名：始终指向最新 chat 模型，版本会漂移，不适合需要可复现结果的设计任务；请改用固定模型 id。',
  },
  ...['1', '1.1', '1.2'].map((v) => ({
    id: `gpt-live-${v}`,
    label: `GPT-Live-${v}`,
    status: MODEL_STATUS.UNSUITABLE,
    series: 'live',
    note: 'Live API 实时语音/视频会话（按分钟计费），不用于文本设计',
    strengths: 'Live API 实时语音/视频会话模型（按分钟计费，后端模型与工具另计）；本插件走 chat/completions 文本+图像设计，不使用它。',
  })),
  {
    id: 'gpt-6.3-astra-healthcare',
    label: 'GPT-6.3 Astra Healthcare',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'healthcare',
    note: '医疗配置（仅面向符合资格的医疗客户，Responses API）',
    strengths: '医疗配置（Healthcare）：仅面向符合资格的医疗客户，经 Responses API 提供（2026-11-24 发布说明）；本插件不走该接口，不用它。',
  },
  {
    id: 'gpt-6.2-astra-healthcare',
    label: 'GPT-6.2 Astra Healthcare',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'healthcare',
    note: '医疗配置（仅面向符合资格的医疗客户，Responses API）',
    strengths: '医疗配置（Healthcare）：仅面向符合资格的医疗客户，经 Responses API 提供；本插件不走该接口，不用它。',
  },
  {
    id: 'gpt-6.2-sol-healthcare',
    label: 'GPT-6.2 Sol Healthcare',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'healthcare',
    note: '医疗配置（仅面向符合资格的医疗客户，Responses API）',
    strengths: '医疗配置（Healthcare）：仅面向符合资格的医疗客户，经 Responses API 提供；本插件不走该接口，不用它。',
  },
  {
    id: 'gpt-6.1-sol-healthcare',
    label: 'GPT-6.1 Sol Healthcare',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'healthcare',
    note: '医疗配置（仅面向符合资格的医疗客户，Responses API）',
    strengths: '医疗配置（Healthcare）：仅面向符合资格的医疗客户，经 Responses API 提供；本插件不走该接口，不用它。',
  },
  {
    id: 'gpt-6.1-terra-healthcare',
    label: 'GPT-6.1 Terra Healthcare',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'healthcare',
    note: '医疗配置（仅面向符合资格的医疗客户，Responses API）',
    strengths: '医疗配置（Healthcare）：仅面向符合资格的医疗客户，经 Responses API 提供；本插件不走该接口，不用它。',
  },
  {
    id: 'gpt-6-luna-healthcare',
    label: 'GPT-6 Luna Healthcare',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'healthcare',
    note: '医疗配置（仅面向符合资格的医疗客户，Responses API）',
    strengths: '医疗配置（Healthcare）：仅面向符合资格的医疗客户，经 Responses API 提供；本插件不走该接口，不用它。',
  },
  {
    id: 'gpt-6-astra-healthcare',
    label: 'GPT-6 Astra Healthcare',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'healthcare',
    note: '医疗配置（仅面向符合资格的医疗客户，Responses API）',
    strengths: '医疗配置（Healthcare）：仅面向符合资格的医疗客户，经 Responses API 提供；本插件不走该接口，不用它。',
  },
  {
    id: 'gpt-5.5-pro-2026-04-23',
    label: 'GPT-5.5 Pro (2026-04-23)',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'snapshot',
    note: '日期快照（与无日期版重复，默认折叠）',
    strengths: '日期快照：与无日期版 gpt-5.5-pro 重复；价格未单独登记，以 OpenAI 官方价目为准。',
  },
  {
    id: 'gpt-5.5-2026-04-23',
    label: 'GPT-5.5 (2026-04-23)',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'snapshot',
    note: '日期快照（与无日期版重复；SDK 标已弃用）',
    strengths: '日期快照：与无日期版 gpt-5.5 重复；SDK 标注已弃用；价格未单独登记，以官方价目为准。',
  },
  {
    id: 'gpt-5.4-mini-2026-03-17',
    label: 'GPT-5.4 Mini (2026-03-17)',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'snapshot',
    note: '日期快照（与无日期版重复，默认折叠）',
    strengths: '日期快照：与无日期版 gpt-5.4-mini 重复；价格未单独登记，以 OpenAI 官方价目为准。',
  },
  {
    id: 'gpt-5.4-nano-2026-03-17',
    label: 'GPT-5.4 Nano (2026-03-17)',
    status: MODEL_STATUS.UNSUITABLE,
    series: 'snapshot',
    note: '日期快照（与无日期版重复；SDK 标已弃用，公告关停 2027-04-01）',
    strengths: '日期快照：与无日期版 gpt-5.4-nano 重复；SDK 标注已弃用，公告关停日期 2027-04-01；价格未单独登记。',
  },
]);

export const MODEL_STATUS_LABELS = Object.freeze({
  [MODEL_STATUS.CURRENT]: '推荐（当前代/官方推荐）',
  [MODEL_STATUS.LEGACY]: '过时（旧代）',
  [MODEL_STATUS.UNSUITABLE]: '不适用于本任务',
  [MODEL_STATUS.UNREGISTERED]: '未登记',
});

export const DEFAULTS = Object.freeze({
  enabled: true,
  provider: 'openai',
  apiKeyEnv: 'OPENAI_API_KEY',
  apiBase: 'https://api.openai.com/v1',
  defaultModel: 'gpt-6.3-astra',
  allowedModels: ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-5.6-sol'],
  maxInlineBytes: 18 * 1024 * 1024,
  outputDir: 'gpt-designer-output',
  assetDir: 'design-assets',
  timeouts: { design: 300_000, delegate: 900_000, asset: 300_000 },
  retry: { maxRetries: 2, baseDelayMs: 2000, maxDelayMs: 15000 },
  usageLog: true,
});

const HEALTHCARE_RE = /-healthcare$/;
const LIVE_RE = /-live(?:[.\d]|$|-)/;
const DATED_RE = /-\d{4}-\d{2}-\d{2}$/;
const PRICE_NUMBER_KEYS = ['input', 'output', 'cachedInput', 'perMinute', 'videoPerMinute', 'standbyPerMinute'];

function nonEmptyString(value, fallback) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
}

function stringList(value, fallback) {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    const s = typeof item === 'string' ? item.trim() : '';
    if (s === '' || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out.length > 0 ? out : [...fallback];
}

function sanitizePricePatch(patch) {
  const out = {};
  for (const key of PRICE_NUMBER_KEYS) {
    if (Number.isFinite(patch[key]) && patch[key] >= 0) out[key] = patch[key];
  }
  if (typeof patch.note === 'string') out.note = patch.note;
  return out;
}

/** Merge config-provided price overrides (`modelPricing`) over the default table. */
export function mergeModelPricing(overrides) {
  const merged = {};
  for (const [id, price] of Object.entries(MODEL_PRICING)) merged[id] = { ...price };
  if (overrides !== null && typeof overrides === 'object' && !Array.isArray(overrides)) {
    for (const [id, patch] of Object.entries(overrides)) {
      const key = typeof id === 'string' ? id.trim() : '';
      if (key === '' || patch === null || typeof patch !== 'object' || Array.isArray(patch)) continue;
      merged[key] = { ...(merged[key] ?? {}), ...sanitizePricePatch(patch) };
    }
  }
  return merged;
}

/** Normalize raw plugin config into the resolved shape used by the tools. */
export function resolveConfig(input = {}) {
  const raw = input !== null && typeof input === 'object' ? input : {};
  const defaultModel = nonEmptyString(raw.defaultModel, DEFAULTS.defaultModel);
  const allowedModels = stringList(raw.allowedModels, DEFAULTS.allowedModels);
  if (!allowedModels.includes(defaultModel)) allowedModels.unshift(defaultModel);
  const timeoutsIn = raw.timeouts !== null && typeof raw.timeouts === 'object' ? raw.timeouts : {};
  const retryIn = raw.retry !== null && typeof raw.retry === 'object' ? raw.retry : {};
  const maxInline = Number.isFinite(raw.maxInlineBytes) && raw.maxInlineBytes > 0 ? raw.maxInlineBytes : DEFAULTS.maxInlineBytes;
  return {
    enabled: raw.enabled !== false,
    provider: nonEmptyString(raw.provider, DEFAULTS.provider),
    apiKeyEnv: nonEmptyString(raw.apiKeyEnv, DEFAULTS.apiKeyEnv),
    apiBase: nonEmptyString(raw.apiBase, DEFAULTS.apiBase),
    defaultModel,
    allowedModels,
    modelPricing: mergeModelPricing(raw.modelPricing),
    maxInlineBytes: maxInline,
    outputDir: nonEmptyString(raw.outputDir, DEFAULTS.outputDir),
    assetDir: nonEmptyString(raw.assetDir, DEFAULTS.assetDir),
    timeouts: {
      design: Number.isFinite(timeoutsIn.design) && timeoutsIn.design > 0 ? timeoutsIn.design : DEFAULTS.timeouts.design,
      delegate: Number.isFinite(timeoutsIn.delegate) && timeoutsIn.delegate > 0 ? timeoutsIn.delegate : DEFAULTS.timeouts.delegate,
      asset: Number.isFinite(timeoutsIn.asset) && timeoutsIn.asset > 0 ? timeoutsIn.asset : DEFAULTS.timeouts.asset,
    },
    retry: {
      maxRetries: Number.isInteger(retryIn.maxRetries) && retryIn.maxRetries >= 0 ? retryIn.maxRetries : DEFAULTS.retry.maxRetries,
      baseDelayMs: Number.isFinite(retryIn.baseDelayMs) && retryIn.baseDelayMs >= 0 ? retryIn.baseDelayMs : DEFAULTS.retry.baseDelayMs,
      maxDelayMs: Number.isFinite(retryIn.maxDelayMs) && retryIn.maxDelayMs >= 0 ? retryIn.maxDelayMs : DEFAULTS.retry.maxDelayMs,
    },
    usageLog: raw.usageLog !== false,
  };
}

export function unwrapConfig(rawConfig) {
  return rawConfig !== null && typeof rawConfig === 'object' ? rawConfig : {};
}

/** Unknown-id fallback rules, so new live-list entries still get grouped honestly. */
function synthesizeModel(id) {
  const s = String(id);
  const base = { id: s, label: s };
  if (HEALTHCARE_RE.test(s)) {
    return {
      ...base,
      status: MODEL_STATUS.UNSUITABLE,
      series: 'healthcare',
      note: '医疗配置（默认折叠）',
      strengths: '医疗配置（Healthcare）：仅面向符合资格的医疗客户，经 Responses API 提供；本插件不走该接口，不用它。',
    };
  }
  if (LIVE_RE.test(s)) {
    return {
      ...base,
      status: MODEL_STATUS.UNSUITABLE,
      series: 'live',
      note: 'Live API 实时语音/视频会话（按分钟计费），不用于文本设计',
      strengths: 'Live API 实时语音/视频会话模型（按分钟计费）；本插件走 chat/completions 文本+图像设计，不使用它。',
    };
  }
  if (s === 'chat-latest' || /-chat-latest$/.test(s)) {
    return {
      ...base,
      status: MODEL_STATUS.UNSUITABLE,
      series: 'alias',
      note: '滚动别名（版本会漂移）',
      strengths: '滚动别名：始终指向最新 chat 模型，版本会漂移，不适合需要可复现结果的设计任务。',
    };
  }
  if (DATED_RE.test(s)) {
    return {
      ...base,
      status: MODEL_STATUS.UNSUITABLE,
      series: 'snapshot',
      note: '日期快照（与无日期版重复，默认折叠）',
      strengths: '日期快照：与无日期版重复；价格未单独登记，以 OpenAI 官方价目为准。',
    };
  }
  if (/^gpt-5[.-]/.test(s) || /^gpt-4/.test(s)) {
    return {
      ...base,
      status: MODEL_STATUS.LEGACY,
      series: 'other',
      note: '旧代（5.x/4.x），默认折叠',
      strengths: '旧代模型（GPT-5.x/4.x），已被 6.x 取代；价格未登记，以 OpenAI 官方价目为准。',
    };
  }
  if (/^gpt-6\.1-/.test(s) || /^gpt-6\.2-/.test(s)) {
    return {
      ...base,
      status: MODEL_STATUS.LEGACY,
      series: 'other',
      note: '旧代（6.1/6.2），默认折叠',
      strengths: '旧代模型（GPT-6.1/6.2 代），默认折叠；价格未登记，以 OpenAI 官方价目为准。',
    };
  }
  return {
    ...base,
    status: MODEL_STATUS.UNREGISTERED,
    series: 'unknown',
    note: '本插件未收录（需先核实能力与价格）',
    strengths: `本插件未收录该模型的定位与价格（${PRICE_UNKNOWN}）。`,
  };
}

/** Look up model metadata by exact id, falling back to pattern rules for unseen ids. */
export function modelInfo(id) {
  const exact = MODEL_CHOICES.find((m) => m.id === id);
  return exact ?? synthesizeModel(id);
}

export function modelLabel(id) {
  return modelInfo(id).label ?? id;
}

export function modelNote(id) {
  return modelInfo(id).note;
}

export function modelStatus(id) {
  return modelInfo(id).status;
}

export function isRecommended(id) {
  return modelStatus(id) === MODEL_STATUS.CURRENT;
}

export function isLegacy(id) {
  return modelStatus(id) === MODEL_STATUS.LEGACY;
}

export function isUnsuitable(id) {
  return modelStatus(id) === MODEL_STATUS.UNSUITABLE;
}

/** Price entry for one model, honoring config overrides. */
export function modelPrice(id, pricing) {
  const table = pricing ?? MODEL_PRICING;
  return Object.prototype.hasOwnProperty.call(table, id) ? table[id] : null;
}

function money(n) {
  if (Number.isInteger(n)) return String(n);
  const trimmed = String(Number(n.toFixed(4)));
  const decimals = trimmed.includes('.') ? trimmed.split('.')[1].length : 0;
  return decimals < 2 ? n.toFixed(2) : trimmed;
}

/** One-line price text for a model, or the honest "unknown" marker. */
export function formatModelPrice(id, pricing) {
  const p = modelPrice(id, pricing);
  if (p === null || p === undefined) return PRICE_UNKNOWN;
  const notes = typeof p.note === 'string' && p.note !== '' ? [p.note] : [];
  if (Number.isFinite(p.perMinute)) {
    const parts = [`$${money(p.perMinute)}/分钟`];
    if (Number.isFinite(p.videoPerMinute)) parts.push(`流式视频 +$${money(p.videoPerMinute)}/分钟`);
    if (Number.isFinite(p.standbyPerMinute)) parts.push(`待机 $${money(p.standbyPerMinute)}/分钟`);
    return [...parts, ...notes].join('；');
  }
  const parts = [];
  if (Number.isFinite(p.input) || Number.isFinite(p.output)) {
    const input = Number.isFinite(p.input) ? `$${money(p.input)} 输入` : '输入价未登记';
    const output = Number.isFinite(p.output) ? `$${money(p.output)} 输出` : '输出价未登记';
    parts.push(`${input} / ${output} 每百万 token`);
  }
  if (Number.isFinite(p.cachedInput)) parts.push(`缓存输入 $${money(p.cachedInput)}`);
  parts.push(...notes);
  return parts.length > 0 ? parts.join('；') : PRICE_UNKNOWN;
}

const DESCRIPTION_PREFIX = {
  [MODEL_STATUS.CURRENT]: '',
  [MODEL_STATUS.LEGACY]: '【过时·不推荐】',
  [MODEL_STATUS.UNSUITABLE]: '【不适用于本任务】',
  [MODEL_STATUS.UNREGISTERED]: '【未登记】',
};

/** Confirmation-choice description: 特色/定位 + 花销 (+ status prefix when not current). */
export function modelDescription(id, pricing) {
  const info = modelInfo(id);
  const price = formatModelPrice(id, pricing);
  const prefix = DESCRIPTION_PREFIX[info.status] ?? '';
  const priceSentence = price === PRICE_UNKNOWN ? `${PRICE_UNKNOWN}。` : `价格：${price}。`;
  if (info.status === MODEL_STATUS.UNREGISTERED) {
    return `${prefix}本插件未收录该模型（${PRICE_UNKNOWN}）。请先核实能力与价格，谨慎选用。`;
  }
  return `${prefix}${info.strengths} ${priceSentence}`;
}
