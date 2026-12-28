# dsh-gpt-designer

DeepSeek Harness 的 UI/UX 设计插件「GPT 设计师」：经用户同意后调用 OpenAI 模型做设计分析，并提供子代理委派（可被 DSH workflow 子代理调用）。

| 工具 | 作用 |
|---|---|
| `gpt_designer_models` | 实时拉 OpenAI 模型列表：按「推荐 / 过时 / 不适用于本任务 / 未登记」分组，带定位与价格，给主 session 初筛并折叠后传 `candidates` |
| `gpt_design` | 直连 OpenAI chat/completions 做 UI/UX 设计（文本 + 截图/文件） |
| `gpt_design_delegate` | 征得同意后起 DSH 子代理（openai provider）做多步设计任务 |
| `gpt_design_asset` | 经同意后用 GPT 设计师生成 / 修改 SVG 设计资产（矢量图标、icon、线条简图、标志等），保存 .svg 到工作区并返回路径 |

内置技能 `gpt-designer` 告诉主代理何时用、怎么用、先把模型折叠到 1–3 个候选、同意与隐私、结果评估。

## 模型列表与初筛

- `gpt_designer_models` 输出四组：
  - **推荐（当前代 / 官方推荐）**：`gpt-6.3-astra`（当前旗舰、设计默认）、`gpt-6.2-sol`（官方推荐的平衡档）、`gpt-6-luna`（经济档）；
  - **过时（旧代，默认折叠）**：`gpt-6.2-astra`、`gpt-6.1-sol`、`gpt-6.1-terra`、`gpt-5.6-*`、`gpt-5.5*`、`gpt-5.4-*` 等；
  - **不适用于本任务（默认折叠）**：`*-live-*`（实时语音/视频，按分钟计价）、`*-healthcare`（仅面向符合资格的医疗客户，Responses API）、`chat-latest`（滚动别名）、带日期的快照（`*-2026-*`，与无日期版重复）；
  - **未登记（默认折叠）**：本插件未收录的模型 id，需先核实能力与价格。
- 每行含定位与价格（USD / 每百万 token；Live 模型按分钟）。价格来源：[OpenAI 官方定价页](https://developers.openai.com/zh-Hans/api/docs/pricing) 与 [OpenAI 官方模型页](https://developers.openai.com/api/docs/models)（2026-12-28 查得）；查不到的价格标「价格未登记，以 OpenAI 官方价目为准」，不编造。
- 系列定位：官方只给了「6.3 Astra = 复杂推理/编程旗舰、6.2 Sol = 兼顾智能与成本、6 Luna = 成本敏感/大批量」三条选型建议；Astra / Sol / Terra / Luna 命名的完整区别未查到官方说明，标「系列定位未在插件中说明」，不猜。
- 输出结尾指示主 session：按本次任务折叠掉过时与不能满足需求的模型，只把合适的 1–3 个 id 作为 `candidates` 传下去。

## 同意流程

- 确认框列出将发送给 OpenAI 的文件和模型选项；每个选项说明 = **特色/定位 + 价格**，对模型一无所知的用户也能选。过时模型标「【过时·不推荐】」，不适用模型标「【不适用于本任务】」，未登记标「【未登记】」。
- 未传 `candidates` 且未指定 `model` 时，确认框默认只列当前代推荐（过时模型自动折叠），并保留「由智能体自行选择」与「不调用 GPT 设计师」。
- 显式传入的 `candidates` 或 `model` 里若包含过时/不适用模型，会保留该选项并在说明里标注（不静默丢掉显式请求）。
- 用户在框里**自己写回答**（没选选项）不算同意：工具返回「还不是同意」+ 原话，主 session 先分析，再带 `confirmed: true` 调用，弹出「确认执行」框二次确认后才发送。
- 用户选「不调用 GPT 设计师」、跳过或 120 秒无人回答：不调用、不外发。

## 配置

| 键 | 默认 | 说明 |
|---|---|---|
| `apiKeyEnv` | `OPENAI_API_KEY` | 凭据名（DSH credentials） |
| `apiBase` | `https://api.openai.com/v1` | API 基地址 |
| `defaultModel` | `gpt-6.3-astra` | 默认模型 |
| `allowedModels` | `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-sol`, `gpt-5.6-sol` | 确认框候选池；未传 `candidates` 时只展示其中当前代推荐的模型（过时模型默认折叠） |
| `modelPricing` | `{}` | 覆盖/补充模型价格表（USD / 百万 token 或按分钟），形如 `{ "gpt-6.3-astra": { "input": 8, "output": 40 } }` |

## 测试

```bash
npm test
# 或
node --test test/*.test.mjs
```


## 设计资产（gpt_design_asset）

- 用途：UI/UX 设计中或单独要求时，产出**矢量**设计资产（图标 / icon / 线条简图 / 标志），写成 `.svg` 文件。
- 参数：`prompt`（设计简报：尺寸/viewBox/风格/颜色）、`files`（参考照片、现有 SVG、代码等）、`output_path`（可选，相对 cwd 或绝对；不以 .svg 结尾自动补）、`allow_overwrite`（默认 false，目标已存在时在同意前就报错，不静默覆盖）、`model` / `candidates` / `confirmed`（同意流程同 gpt_design）。
- 默认保存：`<cwd>/design-assets/<slug>-<时间>.svg`（`assetDir` 可配置）。
- 校验：必须能从回复里提取 `<svg>…</svg>`，根元素带 `xmlns="http://www.w3.org/2000/svg"` 与 viewBox；含 `<script>`、事件属性（`on*=`）、`javascript:`、`foreignObject`/`iframe`/`object`/`embed` 的会被拒绝且不写文件。
- 返回：文件绝对路径、字节数、viewBox 摘要、模型解释（非 SVG 文字）。
- 系统提示要求模型只输出 SVG 源码；颜色可用 currentColor，适配深浅主题。
