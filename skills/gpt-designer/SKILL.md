# GPT 设计师（gpt-designer）

当任务涉及 **UI/UX 设计**时使用本技能：界面评审、布局/配色/交互方案、设计系统与组件、桌面（Qt/Plasma）或 Web 界面的重构建议。
触发词：「GPT 设计师」。

## 工具怎么选

- `gpt_designer_models` —— 实时拉 OpenAI 模型列表（按 created 新→旧，带擅长说明）。主 session 先用它初筛，把选出的 id 当作 `candidates` 传下去。
- `gpt_design` —— 直连 OpenAI 做一次性 UI/UX 设计：给 `prompt` 设计简报 + `files`（截图/文本/代码），返回设计判断、具体方案、下一步。默认模型 `gpt-6.3-astra`。
- `gpt_design_delegate` —— 先征得用户同意，再起一个 DSH 子代理（openai provider）做多步设计任务（看多张截图、迭代方案、写文件）。子代理继承本预设，可用 `gpt_design`、`read_image`、读写/`bash` 等。

## 工作流 + 子代理用法

- 复杂的设计任务可以放进 DSH `workflow` 脚本，用 `agent(...)` 起子代理，在子代理提示里让它调用 `gpt_design` / `gpt_design_delegate`。
- 简易的一次性设计直接用 `gpt_design`；需要多步（看图→改→再验）才用 `gpt_design_delegate`。

## 同意、费用与隐私

- 主代理调用 `gpt_design` / `gpt_design_delegate` 时会弹确认框：列出将发送给 OpenAI 的文件、模型选项以及「不调用 GPT 设计师」。
- 用户**自己写回答**（没选选项）时工具返回「还不是同意」+ 原话：按它返回的提示，主 session 先分析你的回答，要执行就重新调用并带 `confirmed: true`，再弹一次「确认执行」框；用户确认后才发送。
- 用户选「不调用 GPT 设计师」/跳过/120 秒无人答：停止，不重试同一请求。
- 这些文件会离开本机发送到 OpenAI，可能产生费用；只发完成任务所必需的文件。

## 结果评估（必须做）

- 设计建议里对截图的描述要核对——是否编造了截图里没有的内容；不确定的标出来。
- 方案是否可实施（给出组件/参数/文件/验收点）。不通过就明说缺口，问用户是否重试或换方法。
