/**
 * 设计资产生成：把 GPT 设计师返回的文本里提取 SVG，做安全校验并生成文件名。
 * 纯函数放在这里便于单测（register.js 只负责同意流程、调用与写文件）。
 */

export const ASSET_SYSTEM = [
  '你是一位资深 UI/UX 与矢量图形设计师（10 年以上，熟悉桌面 Qt/Plasma 图标设计、SVG 手写与线稿）。',
  '你的任务：根据用户的设计简报与参考文件，产出一个可直接使用的 SVG 设计资产（矢量图标、icon、线条简图、标志等）。',
  '硬性输出要求（必须遵守）：',
  '1. 只输出一个完整的 SVG 源码：以 <svg 开头、以 </svg> 结尾；不要额外解释文字（需要简短说明可放在 SVG 注释里，但不要放在 SVG 外）。',
  '2. 根元素必须含 xmlns="http://www.w3.org/2000/svg" 与明确的 viewBox；保持可缩放。',
  '3. 只使用基础矢量元素（path/line/rect/circle/ellipse/polygon/polyline/g/defs/use/linearGradient/radialGradient/clipPath 等）；不要外链图片、字体或 CSS；不要 <script>、事件属性（on*=）、javascript:、foreignObject、iframe。',
  '4. 颜色可用 currentColor 或简报指定；默认保持单色线条，适配深色/浅色背景（除非简报另有要求）。',
  '5. 严格遵守简报里的尺寸/风格/语义；不确定的细节按简洁、可辨识、与当前项目风格一致来做，并在注释里标出不确定。',
].join('\n');

/** 从模型输出里提取第一个完整的 <svg>…</svg>（允许被 markdown 代码块包裹）。 */
export function extractSvg(text) {
  const s = String(text ?? '');
  const m = s.match(/<svg\b[\s\S]*?<\/svg>/i);
  return m === null ? null : m[0].trim();
}

const UNSAFE_SVG = /<\s*(?:script|foreignObject|iframe|object|embed)\b|on[a-z]+\s*=|javascript\s*:/i;

export function checkSvg(svg) {
  if (typeof svg !== 'string' || !/^\s*<svg\b/i.test(svg)) return { ok: false, error: '不是以 <svg> 开头的 SVG 源码' };
  if (!/<\/svg>\s*$/i.test(svg)) return { ok: false, error: 'SVG 不完整（缺少 </svg>）' };
  if (!/\bxmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/i.test(svg)) {
    return { ok: false, error: 'SVG 根元素缺少 xmlns="http://www.w3.org/2000/svg"' };
  }
  if (UNSAFE_SVG.test(svg)) return { ok: false, error: 'SVG 含脚本/事件/嵌入内容，拒绝写入' };
  return { ok: true };
}

/** 从简报里取一个可做文件名的短 slug（中文/字母数字保留，其余压成 -）。 */
export function assetSlug(text, max = 24) {
  const base = String(text ?? '').normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  const clipped = base.slice(0, max).replace(/-+$/g, '');
  return clipped || 'asset';
}

/** 取 SVG 里 viewBox / width / height 的简短摘要（给返回文本用）。 */
export function svgSummary(svg) {
  const s = String(svg ?? '');
  const viewBox = /\bviewBox\s*=\s*["']([^"']+)["']/i.exec(s)?.[1] ?? '';
  const width = /\bwidth\s*=\s*["']([^"']+)["']/i.exec(s)?.[1] ?? '';
  const height = /\bheight\s*=\s*["']([^"']+)["']/i.exec(s)?.[1] ?? '';
  const parts = [];
  if (viewBox !== '') parts.push(`viewBox=${viewBox}`);
  if (width !== '' || height !== '') parts.push(`size=${width || '?'}x${height || '?'}`);
  return parts.join(' ');
}

/** 去掉 SVG 源码后的剩余文字（模型可能夹带的说明），压成单行并截断。 */
export function svgCommentary(text, max = 400) {
  const stripped = String(text ?? '').replace(/<svg\b[\s\S]*?<\/svg>/i, ' ').replace(/```[a-z]*/gi, ' ');
  const s = stripped.replace(/\s+/g, ' ').trim();
  if (s === '') return '';
  return s.length <= max ? s : `${s.slice(0, max)}…`;
}
