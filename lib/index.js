import { fileURLToPath } from 'node:url';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials';
import { BUNDLED_SKILL_RANK } from '@deepseek-ai/dsh-skill';
import z from '@deepseek-ai/schemastery';
import { resolveConfig, unwrapConfig } from './config.js';
import { registerGptDesigner } from './register.js';
import { createSkillProvider } from './skill.js';

export const name = 'gpt-designer';

export const inject = ['tools', 'skills', 'userQuestions', 'subagents', 'workingDirectory'];

const SKILL_NAME = 'gpt-designer';
const SKILL_DESCRIPTION =
  '当任务涉及 UI/UX 设计（界面评审、布局/配色/交互方案、设计系统、桌面 Qt 或 Web 界面重构建议）时使用：'
  + '先用 gpt_designer_models 拉模型列表并折叠过时/不适用模型，再经用户同意后用 OpenAI 的 GPT 设计师工具（gpt_design）或子代理（gpt_design_delegate）完成；'
  + '也能用 gpt_design_asset 经同意生成 SVG 设计资产（矢量图标/简图/标志，存为 .svg），并能被 workflow 里的子代理调用。';

export const Config = z.object({
  enabled: z.boolean().default(true),
  provider: z.string().default('openai').volatile(),
  apiKeyEnv: z.string().role('credential-ref').default('OPENAI_API_KEY').volatile(),
  apiBase: z.string().default('https://api.openai.com/v1').volatile(),
  defaultModel: z.string().default('gpt-6.3-astra').volatile(),
  maxInlineBytes: z.number().default(18 * 1024 * 1024).volatile(),
  assetDir: z.string().default('design-assets'),
  // 可配置价格表覆盖（USD / 百万 token 或按分钟）：{ "model-id": { input, output, cachedInput, perMinute, note } }
  modelPricing: z.dict(z.any()).default({}),
});

function liveConfig(rawConfig) {
  const read = () => resolveConfig(unwrapConfig(rawConfig));
  return new Proxy({}, {
    get: (_target, prop) => Reflect.get(read(), prop),
    has: (_target, prop) => prop in read(),
    ownKeys: () => Reflect.ownKeys(read()),
    getOwnPropertyDescriptor: (_target, prop) => {
      const descriptor = Object.getOwnPropertyDescriptor(read(), prop);
      return descriptor === undefined ? undefined : { ...descriptor, configurable: true };
    },
  });
}

export function apply(ctx, rawConfig) {
  const config = liveConfig(rawConfig);
  if (!resolveConfig(unwrapConfig(rawConfig)).enabled) return;
  const skillDir = fileURLToPath(new URL('../skills/gpt-designer/', import.meta.url));
  const skillBody = new URL('../skills/gpt-designer/SKILL.md', import.meta.url);
  const skillProvider = createSkillProvider({
    name: SKILL_NAME,
    description: SKILL_DESCRIPTION,
    bodyUrl: skillBody,
    resourceBasePath: skillDir,
    rank: BUNDLED_SKILL_RANK,
  });
  registerGptDesigner(ctx, config, { defineTool, credentialRef, resolveCredentialRef, skillProvider });
}
