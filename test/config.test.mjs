import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODEL_CHOICES,
  MODEL_PRICING,
  MODEL_STATUS,
  PRICE_UNKNOWN,
  PRICING_SOURCE_URL,
  PRICING_VERIFIED_AT,
  formatModelPrice,
  modelDescription,
  modelInfo,
  resolveConfig,
} from '../lib/config.js';

// 2026-12-28 实测 gpt_designer_models 的 30 个模型 id：目录必须全部覆盖（不靠兜底规则）。
const LIVE_IDS = [
  'gpt-live-1.2', 'gpt-6.3-astra', 'gpt-6.3-astra-healthcare', 'gpt-6-luna-healthcare',
  'gpt-6.1-terra-healthcare', 'gpt-live-1.1', 'gpt-6.2-sol', 'gpt-6.2-sol-healthcare',
  'gpt-6.2-astra-healthcare', 'gpt-6.2-astra', 'gpt-6.1-sol-healthcare', 'gpt-6-astra-healthcare',
  'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-luna', 'gpt-6-sol', 'gpt-live-1', 'gpt-6-astra',
  'gpt-5.6-luna', 'gpt-5.6-terra', 'gpt-5.6-sol', 'chat-latest', 'gpt-5.5-pro-2026-04-23',
  'gpt-5.5-pro', 'gpt-5.5-2026-04-23', 'gpt-5.5', 'gpt-5.4-mini', 'gpt-5.4-mini-2026-03-17',
  'gpt-5.4-nano', 'gpt-5.4-nano-2026-03-17',
];

test('model catalog covers every observed live model id with a known status', () => {
  const byId = new Map(MODEL_CHOICES.map((m) => [m.id, m]));
  for (const id of LIVE_IDS) {
    const entry = byId.get(id);
    assert.ok(entry, `missing catalog entry: ${id}`);
    assert.ok(
      [MODEL_STATUS.CURRENT, MODEL_STATUS.LEGACY, MODEL_STATUS.UNSUITABLE].includes(entry.status),
      `${id} has unexpected status ${entry.status}`,
    );
    assert.ok(typeof entry.strengths === 'string' && entry.strengths.length > 10, `${id} needs strengths`);
  }
  // 默认 allowedModels 里只有 6.3-astra 和 6.2-sol 是当前代推荐。
  const current = MODEL_CHOICES.filter((m) => m.status === MODEL_STATUS.CURRENT).map((m) => m.id);
  assert.deepEqual(current.sort(), ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra'].sort());
});

test('prices come with a source URL and date; unknown prices are marked, not invented', () => {
  assert.match(PRICING_SOURCE_URL, /^https:\/\/developers\.openai\.com\//);
  assert.equal(PRICING_VERIFIED_AT, '2026-12-28');
  const astra = formatModelPrice('gpt-6.3-astra');
  assert.match(astra, /\$8 输入 \/ \$40 输出 每百万 token/);
  assert.match(astra, /\$0\.40/);
  const sol = formatModelPrice('gpt-6.2-sol');
  assert.match(sol, /\$2 输入 \/ \$10 输出/);
  // 没有价格条目的旧代模型：必须明确标未知。
  assert.equal(formatModelPrice('gpt-6-astra'), PRICE_UNKNOWN);
  assert.ok(!Object.prototype.hasOwnProperty.call(MODEL_PRICING, 'gpt-6-astra'));
  // 按分钟计价的 Live 模型。
  assert.match(formatModelPrice('gpt-live-1.2'), /\$0\.05\/分钟/);
});

test('model descriptions carry strengths, price and an outdated/unsuitable marker', () => {
  const current = modelDescription('gpt-6.3-astra');
  assert.match(current, /旗舰/);
  assert.match(current, /价格：\$8 输入 \/ \$40 输出/);
  assert.ok(!current.startsWith('【'));

  const legacy = modelDescription('gpt-6.2-astra');
  assert.ok(legacy.startsWith('【过时·不推荐】'), legacy);
  assert.match(legacy, /价格：\$8 输入 \/ \$40 输出/);

  const live = modelDescription('gpt-live-1.2');
  assert.ok(live.startsWith('【不适用于本任务】'), live);
  assert.match(live, /\$0\.05\/分钟/);

  const healthcare = modelDescription('gpt-6.3-astra-healthcare');
  assert.ok(healthcare.startsWith('【不适用于本任务】'));
  assert.match(healthcare, /医疗/);

  const alias = modelDescription('chat-latest');
  assert.ok(alias.startsWith('【不适用于本任务】'));
  assert.match(alias, /滚动别名/);

  const unknown = modelDescription('gpt-9-future');
  assert.ok(unknown.startsWith('【未登记】'), unknown);
  assert.ok(unknown.includes(PRICE_UNKNOWN));
});

test('pattern rules group unseen ids honestly instead of guessing', () => {
  assert.equal(modelInfo('gpt-9-future').status, MODEL_STATUS.UNREGISTERED);
  assert.equal(modelInfo('gpt-7-live-2').status, MODEL_STATUS.UNSUITABLE);
  assert.equal(modelInfo('gpt-7-something-healthcare').status, MODEL_STATUS.UNSUITABLE);
  assert.equal(modelInfo('gpt-5.7-sol').status, MODEL_STATUS.LEGACY);
  assert.equal(modelInfo('gpt-6.2-anything').status, MODEL_STATUS.LEGACY);
  assert.equal(modelInfo('gpt-7-2027-01-01').status, MODEL_STATUS.UNSUITABLE);
});

test('resolveConfig merges configurable modelPricing overrides', () => {
  const cfg = resolveConfig({ modelPricing: { 'gpt-6.3-astra': { input: 1, output: 2, bogus: 'x' }, 'my-custom-model': { input: 0.5, output: 1.5 } } });
  assert.match(formatModelPrice('gpt-6.3-astra', cfg.modelPricing), /\$1 输入 \/ \$2 输出/);
  assert.match(modelDescription('gpt-6.3-astra', cfg.modelPricing), /价格：\$1 输入 \/ \$2 输出/);
  assert.match(formatModelPrice('my-custom-model', cfg.modelPricing), /\$0\.50 输入 \/ \$1\.50 输出/);
  // 未覆盖的模型仍用默认表。
  assert.match(formatModelPrice('gpt-6.2-sol', cfg.modelPricing), /\$2 输入 \/ \$10 输出/);
  // 原表不被污染。
  assert.match(formatModelPrice('gpt-6.3-astra'), /\$8 输入 \/ \$40 输出/);
});
