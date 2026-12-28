/**
 * Configuration defaults and normalization for dsh-gpt-designer (2026-12-28).
 */

export const MODEL_CHOICES = Object.freeze([
  { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', note: '最新一代（2026-12）UI/UX 设计默认' },
  { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', note: '上一代 Astra' },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', note: '上一代 Sol' },
  { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol', note: '较早一代' },
  { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol', note: '旧一代' },
]);

export const DEFAULTS = Object.freeze({
  enabled: true,
  provider: 'openai',
  apiKeyEnv: 'OPENAI_API_KEY',
  apiBase: 'https://api.openai.com/v1',
  defaultModel: 'gpt-6.3-astra',
  allowedModels: ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-5.6-sol'],
  maxInlineBytes: 18 * 1024 * 1024,
  outputDir: 'gpt-designer-output',
  timeouts: { design: 300_000, delegate: 900_000 },
  retry: { maxRetries: 2, baseDelayMs: 2000, maxDelayMs: 15000 },
  usageLog: true,
});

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
    maxInlineBytes: maxInline,
    outputDir: nonEmptyString(raw.outputDir, DEFAULTS.outputDir),
    timeouts: {
      design: Number.isFinite(timeoutsIn.design) && timeoutsIn.design > 0 ? timeoutsIn.design : DEFAULTS.timeouts.design,
      delegate: Number.isFinite(timeoutsIn.delegate) && timeoutsIn.delegate > 0 ? timeoutsIn.delegate : DEFAULTS.timeouts.delegate,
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

export function modelLabel(id) {
  return MODEL_CHOICES.find((m) => m.id === id)?.label ?? id;
}

export function modelNote(id) {
  return MODEL_CHOICES.find((m) => m.id === id)?.note;
}
