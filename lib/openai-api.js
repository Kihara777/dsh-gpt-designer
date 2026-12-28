/**
 * Minimal OpenAI client for the GPT designer plugin:
 * - listModels(): GET /models
 * - chatDesign(): POST /chat/completions with text + image inputs
 * No SDK dependency (pure fetch), so unit tests can inject fetchImpl.
 */
import { readFile } from 'node:fs/promises';

export class OpenAIApiError extends Error {
  constructor(message, { code = 'OPENAI_API_ERROR', status, cause, retryable = false } = {}) {
    super(message);
    this.name = 'OpenAIApiError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    if (cause !== undefined) this.cause = cause;
  }
}

const DESIGNER_SYSTEM = [
  '你是一位资深 UI/UX 设计师（10 年以上，熟悉桌面端 Qt/Plasma、移动端与 Web 设计系统）。',
  '你的任务：根据用户的设计简报和附上的截图/文件，给出可落地的界面与交互设计。',
  '输出用中文（代码/标识符/专名原文不翻译），结构清晰：',
  '1) 设计判断与取舍（问题在哪、打算怎么改、为什么这样改）；',
  '2) 具体方案（布局/层级/间距/配色/字体/状态/交互流程，能给 code/token 就给）；',
  '3) 可直接实施的下一步（组件/资源/验收点）。',
  '不要编造截图上没有的东西；不确定的地方明说「不确定」。',
].join('\n');

function isImageMime(mime) {
  return typeof mime === 'string' && mime.startsWith('image/');
}

function isTextMime(mime) {
  return typeof mime === 'string' && (mime.startsWith('text/') || mime === 'application/json' || mime === 'application/xml' || mime === 'text/markdown');
}

function classify(status) {
  if (status === 401 || status === 403) return { code: 'AUTH', retryable: false };
  if (status === 429) return { code: 'RATE_LIMITED', retryable: true };
  if (status === 402) return { code: 'CREDITS_EXHAUSTED', retryable: false };
  if (status >= 500) return { code: 'SERVER_ERROR', retryable: true };
  return { code: 'OPENAI_API_ERROR', retryable: false };
}

export function createOpenAIClient({
  apiBase = 'https://api.openai.com/v1',
  resolveApiKey,
  fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  retry = {},
} = {}) {
  const base = String(apiBase).replace(/\/+$/, '');
  const maxRetries = Number.isInteger(retry.maxRetries) && retry.maxRetries > 0 ? retry.maxRetries : 0;
  const baseDelayMs = Number.isFinite(retry.baseDelayMs) && retry.baseDelayMs >= 0 ? retry.baseDelayMs : 0;
  const maxDelayMs = Number.isFinite(retry.maxDelayMs) && retry.maxDelayMs >= 0 ? retry.maxDelayMs : 0;

  function abortError(signal) {
    return new OpenAIApiError('请求已取消。', { code: 'ABORTED', cause: signal?.reason instanceof Error ? signal.reason : undefined });
  }

  async function apiFetch(pathOrUrl, { method = 'GET', body, signal } = {}) {
    const apiKey = await resolveApiKey();
    if (typeof apiKey !== 'string' || apiKey === '') {
      throw new OpenAIApiError('缺少 OpenAI API 凭据（OPENAI_API_KEY）。', { code: 'MISSING_CREDENTIAL' });
    }
    const url = /^https?:\/\//.test(pathOrUrl) ? pathOrUrl : `${base}${pathOrUrl}`;
    let attempt = 0;
    for (;;) {
      let response;
      try {
        response = await fetchImpl(url, {
          method,
          headers: {
            authorization: `Bearer ${apiKey}`,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body }),
          signal,
        });
      } catch (error) {
        if (signal?.aborted) throw abortError(signal);
        throw new OpenAIApiError(`网络请求失败：${error instanceof Error ? error.message : String(error)}`, { code: 'NETWORK_ERROR', cause: error });
      }
      const status = response.status;
      if ((status === 429 || status >= 500) && attempt < maxRetries && !signal?.aborted) {
        attempt += 1;
        try { await response.body?.cancel?.(); } catch { /* best-effort */ }
        const delay = Math.min(baseDelayMs * (2 ** (attempt - 1)), maxDelayMs);
        if (delay > 0) await sleep(delay);
        continue;
      }
      return response;
    }
  }

  async function expectJson(response, label) {
    let text = '';
    try { text = await response.text(); } catch { /* body unavailable */ }
    let data = null;
    if (text !== '') { try { data = JSON.parse(text); } catch { /* leave null */ } }
    if (!response.ok) {
      const classified = classify(response.status);
      const message = data?.error?.message ?? text ?? response.statusText;
      throw new OpenAIApiError(`${label}失败（HTTP ${response.status}）：${message || '未知错误'}`, { ...classified, status: response.status });
    }
    if (data === null) throw new OpenAIApiError(`${label}返回了无法解析的响应。`, { code: 'BAD_RESPONSE' });
    return data;
  }

  async function listModels({ signal } = {}) {
    const data = await expectJson(await apiFetch('/models', { signal }), '列出 OpenAI 模型');
    return (Array.isArray(data?.data) ? data.data : []).map((m) => ({
      id: typeof m?.id === 'string' ? m.id : '',
      created: Number.isFinite(m?.created) ? m.created : 0,
    })).filter((m) => m.id !== '');
  }

  async function chatDesign({ model, prompt, files = [], maxInlineBytes = 18 * 1024 * 1024, signal, system = DESIGNER_SYSTEM }) {
    const content = [{ type: 'text', text: String(prompt ?? '') }];
    let inlineBytes = 0;
    for (const f of files) {
      const bytes = await readFile(f.absolutePath);
      if (isImageMime(f.mimeType)) {
        inlineBytes += bytes.byteLength;
        if (inlineBytes > maxInlineBytes) throw new OpenAIApiError(`附上的图片超过 maxInlineBytes（${maxInlineBytes} 字节）。`, { code: 'TOO_LARGE' });
        content.push({ type: 'image_url', image_url: { url: `data:${f.mimeType};base64,${bytes.toString('base64')}` } });
      } else if (isTextMime(f.mimeType)) {
        const text = bytes.toString('utf8');
        content.push({ type: 'text', text: `\n\n### 文件：${f.path}\n${text.slice(0, 20000)}` });
      } else {
        content.push({ type: 'text', text: `\n\n（文件 ${f.path}，类型 ${f.mimeType}，未内联；请让用户转成图片或文本）` });
      }
    }
    const body = JSON.stringify({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content },
      ],
    });
    const data = await expectJson(await apiFetch('/chat/completions', { method: 'POST', body, signal }), `OpenAI ${model} 分析`);
    const choice = data?.choices?.[0];
    const message = choice?.message;
    let text = '';
    if (typeof message?.content === 'string') text = message.content;
    else if (Array.isArray(message?.content)) {
      text = message.content.filter((p) => typeof p?.text === 'string').map((p) => p.text).join('\n');
    }
    if (text === '') {
      const reason = message?.refusal ?? choice?.finish_reason ?? '响应里没有文本';
      throw new OpenAIApiError(`OpenAI ${model} 没有返回文本：${reason}`, { code: 'NO_TEXT' });
    }
    return { model, text, finishReason: choice?.finish_reason ?? null, usage: data?.usage ?? null };
  }

  return { listModels, chatDesign, DESIGNER_SYSTEM };
}
