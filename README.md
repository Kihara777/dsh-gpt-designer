# dsh-gpt-designer

DeepSeek Harness 的 UI/UX 设计插件「GPT 设计师」：经用户同意后调用 OpenAI 模型做设计分析，并提供子代理委派（可被 DSH workflow 子代理调用）。

| 工具 | 作用 |
|---|---|
| `gpt_designer_models` | 实时拉 OpenAI 模型列表（created 新→旧，带擅长说明），给主 session 初筛 |
| `gpt_design` | 直连 OpenAI chat/completions 做 UI/UX 设计（文本 + 截图/文件） |
| `gpt_design_delegate` | 征得同意后起 DSH 子代理（openai provider）做多步设计任务 |

内置技能 `gpt-designer` 告诉主代理何时用、怎么用、同意与隐私、结果评估。

## 同意流程

- 确认框列出将发送给 OpenAI 的文件和模型选项（带擅长说明）。
- 用户在框里**自己写回答**（没选选项）不算同意：工具返回「还不是同意」+ 原话，主 session 先分析，再带 `confirmed: true` 调用，弹出「确认执行」框二次确认后才发送。
- 用户选「不调用 GPT 设计师」、跳过或 120 秒无人回答：不调用、不外发。

## 配置

| 键 | 默认 | 说明 |
|---|---|---|
| `apiKeyEnv` | `OPENAI_API_KEY` | 凭据名（DSH credentials） |
| `apiBase` | `https://api.openai.com/v1` | API 基地址 |
| `defaultModel` | `gpt-6.3-astra` | 默认模型 |
| `allowedModels` | `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-sol`, `gpt-5.6-sol` | 确认框候选（也可用 `gpt_designer_models` 的实时列表 + `candidates`） |

## 测试

```bash
node --test test/*.test.mjs
```
