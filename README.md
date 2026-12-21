# 顺带私教 (@oxmumu3/dsh-incidental-learn)

[![npm version](https://img.shields.io/npm/v/@oxmumu3/dsh-incidental-learn?color=2563eb&label=npm)](https://www.npmjs.com/package/@oxmumu3/dsh-incidental-learn)
[![npm downloads](https://img.shields.io/npm/dm/@oxmumu3/dsh-incidental-learn?color=059669&label=downloads)](https://www.npmjs.com/package/@oxmumu3/dsh-incidental-learn)
[![GitHub stars](https://img.shields.io/github/stars/oxmumu3/dsh-incidental-learn?style=flat&color=f59e0b)](https://github.com/oxmumu3/dsh-incidental-learn/stargazers)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b)](LICENSE)
![DSH 0.2.2+](https://img.shields.io/badge/DeepSeek_Harness-0.2.2%2B-1e293b)

> 作者：[牛村木木山](https://github.com/oxmumu3) · [更新日志 / Releases](https://github.com/oxmumu3/dsh-incidental-learn/releases) · [问题反馈 / Issues](https://github.com/oxmumu3/dsh-incidental-learn/issues)  
> 适用宿主：`DeepSeek Harness 0.2.2-rc.2 || 0.2.2-rc.3 || 0.2.2-rc.5`（含 `0.2.3-alpha.*`）

平时照常跟 Agent 协作干活，顺带私教仅在真正遇到反直觉踩坑或跨项目架构、设计取舍的回合末尾，附上一条默认折起的小学习卡；点开后 3 秒直读底牌（不再逼你在干活中途做选择题），感兴趣就点「在右侧深聊」免建新会话多轮追问并一键沉淀过关证据；想系统复盘时回到「一本手账」工作台做行内「10 秒快测」盲选升级、或连抽 3 条串学闯关。

## 在 DeepSeek Harness 中安装

1. 在 DeepSeek Harness 新建会话，点顶部「标准模式」下拉，切到「创造模式」。
2. 复制下面这句话发给 Agent，弹出授权时点「允许」：

```text
请通过插件管理器，从 npm 官方源安装并启用 @oxmumu3/dsh-incidental-learn@latest。完成后请核对版本和启用状态，再带我打开左侧「顺带私教」。
```

（也可以在「插件 -> 添加插件」直接填入 `@oxmumu3/dsh-incidental-learn@latest` 安装并启用。）

开源仓库与图文说明（觉得有帮助欢迎点个 Star）：  
https://github.com/oxmumu3/dsh-incidental-learn

## 界面与日常用法一览

### 1. 一体化 1 对 1 入口 + 刚装好就能看懂的三步原理图（零 Token 开箱）

首次打开保留清晰三步工作原理图（不加载虚假历史数据，不耗模型额度），顶部常驻无框两行「直接开启 1 对 1 专心学习」指令区与四个「尝试推荐」快捷话题，不被历史未看条卡住；积累记录后随时可通过顶栏「工作原理图」按需重看。

![刚装好一眼看懂的三步图解引导](https://raw.githubusercontent.com/oxmumu3/dsh-incidental-learn/main/docs/images/01-welcome.png)

### 2. 对话末尾默认折起的「顺带补充」，3 秒直读零做题摩擦

系统提示词严选只在反直觉踩坑或跨项目架构/设计取舍时附上一条带「附 · 顺带补充」分隔的柔和灰单行折起条，点开直接展示「为什么这么做 / 避开的坑 / 顺手想一层」三行要点，不设选择题打断工作心流；单会话限频且拒绝低价值常规杂活，底部输入栏轻量显示 `顺带学习 · 已存 N 张`。

![对话末尾默认折起的柔和灰顺带学习卡与输入栏轻提醒](https://raw.githubusercontent.com/oxmumu3/dsh-incidental-learn/main/docs/images/02-chat-strip.png)

### 3. 右侧「顺带学习栏」免建会话多轮深聊，主输入框草稿原样保留

看完底牌刚冒出疑问时，点「在右侧深聊」即可在右侧顺带学习栏围绕当前卡片进行真实流式多轮追问（直连宿主默认模型，不新建左侧会话、不打乱主对话草稿），支持快捷追问芯片与一键「聊透了，记入手账」沉淀 `3/4 能复述` 过关证据（支持撤回）。

![右侧顺带学习栏独立边聊边学且主草稿零扰动](https://raw.githubusercontent.com/oxmumu3/dsh-incidental-learn/main/docs/images/03-side-coach.png)

### 4. 「一本手账」集中复盘与盲测 + 三层严选防刷屏

回到左侧「顺带私教」集中工作台：刚抓到的条目以克制 2px 状态色左边线 `0/4 新抓到 · 未看` 直接铺在手账最顶部（最多直铺 3 条，第 4 条起自动收进单行折叠条、滚动上限 8 条防刷屏），在专心复盘态下提供先猜后看的「10 秒快测」原地升级到 `2/4 讲过一轮`；「15 分钟连考」收进工具栏动作按钮与原生模态 `<dialog>`，点击「看手卡」可随时翻阅核心取舍、避坑对照与 4 档过关证据。

![一本手账合一列表与三层防刷屏保护](https://raw.githubusercontent.com/oxmumu3/dsh-incidental-learn/main/docs/images/04-skill-library.png)

## 为什么不会打断、也不会越攒越乱

- **三层防刷屏守卫**：第 1 层提示词严选 + 写入质量门禁拒收常规小修；第 2 层自动捕获未看队列按 FIFO 封顶 `8` 条；第 3 层手账首屏最多直铺最新 `3` 条，第 `4` 条起自动折进单行收纳条并支持一键清理较早旧未看（可撤销）。
- **免建会话多轮深聊**：左侧主会话继续推进任务、草稿原样保留，右侧「顺带学习栏」直接复用宿主默认模型按本卡流式追问，关闭不留左侧会话垃圾。
- **跨视图统一手账**：未看条、学习中、已吃透共居同一本手账，支持状态分段筛选（`全部` / `未看` / `学习中` / `已吃透`）与右侧分类下拉过滤。
- **右侧栏与草稿双保险**：点选项自测若主输入框已有未发送草稿，绝不直接覆盖，先弹出确认条；右侧学习栏与主对话完全隔离。

<details>
<summary>开发者与进阶说明（跨 Agent CLI / 技术架构 / 本地验证）</summary>

### 1. 五格客户端槽位 (`client.js`)

- `sidebar.panellist` + `main` (`key: 'incidental-learn'`)：920px 单栏一本手账、顶部无框两行一体化 1 对 1 专心学习入口、三步工作原理图（0/0 空态直出、积累后可通过顶栏「工作原理图」开关）、先猜后看行内「10 秒快测」原地升级（`0/4 -> 2/4`）、超 3 条未看自动收纳条、单行状态分段与分类下拉筛选，以及两枚原生 `<dialog closedby="any">` 模态窗（经验手卡详单与连抽 3 条串学弹窗）；打开旧版本账本时自动无损升级为四类通用技能维度。
- `conversation.chat.markdown.fence` (`shield` / `learn-quiz` / `learn-pass`)：独立于 `foldCompletedTurns`，流式阶段平稳占位，定稿后就地交互；其中 `shield` 以「附 · 顺带补充」引导线 + 默认折叠柔和灰折起条呈现，未展开也同样静默写入手账顶部（带前端 `cardKey` Set + 后端质量门禁与 8 条封顶）。
- `sidebarRightTabs` + `sidebar.right.pane.tab` (`id: '@oxmumu3/dsh-incidental-learn/coach'`, `kind: 'incidental-learn-coach'`)：右侧「顺带学习栏」免建会话多轮流式深聊，一键记入证据升级至 `3/4 能复述`。
- `conversation.input.right`：顶部输入栏轻提醒胶囊（`顺带学习 · 已存 N 张`）。
- `tool.call.toolview`：`learn_save`、`learn_checkpoint`、`learn_triage` 紧凑单行执行回执。

### 2. 宿主侧能力 (`index.js` + `lib/`)

- 原子多进程共享账本 (`$DSH_HOME/incidental-learn/ledger.json`)：支持 `mtimeMs` 外部变更合并、临时文件 + `renameSync` 原子落盘、自动捕获质量门禁 + 8 条滚动封顶、支持 `clear_older` 与 15 步撤销栈。
- 静态字节预算 `systemPrompt.section`（<= 1150 UTF-8 字节），仅在 `learn_board` 工具可见时注入。
- 4 个同源工具：`learn_board`、`learn_save`、`learn_checkpoint`、`learn_triage`。
- `/api/incidental_learn/view`、`/api/incidental_learn/action` 与 `/api/incidental_learn/coach_chat` 同源路由（带 CSRF/Origin、Content-Type 与包体上限校验；`coach_chat` 复用宿主 `llm.prepareCall` + `agentDefaultModel` 无工具流式回答）。

### 3. 跨 Agent CLI 桥 (`bin/incidental-learn-cli.mjs`)

供 Antigravity、Codex、Claude Code 或 Super Agent 验收脚本向同一份 `ledger.json` 追加候选卡片或导出笔记：

```bash
dsh-incidental-learn add \
  --source antigravity \
  --track track-frontend \
  --title "@container 必须放在多列规则之后" \
  --why "@container 查询本身不增加选择器优先级，需放在基础网格规则之后才能在窄宽下覆盖列数" \
  --rejected "用全局 @media 查询猜测宿主分屏宽度" \
  --probe "如果在父面板同时使用 grid-template-columns 和 @container，谁写在前面会怎样？"

dsh-incidental-learn status
dsh-incidental-learn export --out ./study-notes.md
```

### 4. 本地开发与四层门禁验证

```bash
npm run build        # 将 shared/schema.js 与 src-client/* 编译为单文件 client.js
npm run check:client # 校验包名、零 ESM export、五格槽位挂载与完整卸载
npm test             # 原子账本并发、质量门禁、8条滚动封顶、行内快测原地升级、CLI、HTTP 安全校验、词典与零 Emoji
npm run pack:release # 生成可重现 .tgz 与 .sha256
```

### 5. 离线打包测试（仅限开发者维护脚本）

```bash
dsh plugin --profile desktop add ./oxmumu3-dsh-incidental-learn-0.3.0.tgz
```

</details>

---

## 反馈、更新与同系列开源工具

- **觉得顺手欢迎点个 Star**：[oxmumu3/dsh-incidental-learn](https://github.com/oxmumu3/dsh-incidental-learn)
- **发布记录 / 更新日志**：[GitHub Releases](https://github.com/oxmumu3/dsh-incidental-learn/releases)
- **Bug 反馈与功能建议**：[GitHub Issues](https://github.com/oxmumu3/dsh-incidental-learn/issues)

<details>
<summary>牛村木木山 DSH 插件生态一览（@oxmumu3）</summary>

| 项目 | 定位 | 仓库 |
| --- | --- | --- |
| **发现好插件** (`@oxmumu3/dsh-plugin-finder`) | 需求倒推检索、方案拼装与创造模式补齐 | [dsh-plugin-finder](https://github.com/oxmumu3/dsh-plugin-finder) |
| **DSH Dot** (`@oxmumu3/dsh-project-companion`) | 电脑与手机微信/App 随身项目参谋 | [dsh-project-companion](https://github.com/oxmumu3/dsh-project-companion) |
| **乐乐家庭助手** (`@oxmumu3/dsh-family-assistant`) | 家庭成员隔离微信日常小助手 | [dsh-family-assistant](https://github.com/oxmumu3/dsh-family-assistant) |
| **AI 分身工作台** (`@oxmumu3/dsh-agent-twin`) | 满血隔离 AI 分身与 `/try` 体验大厅 | [ai-twin-starter](https://github.com/oxmumu3/ai-twin-starter) |
| **顺带私教** (`@oxmumu3/dsh-incidental-learn`) | 日常协作防刷屏微学习卡与技能手账 | [dsh-incidental-learn](https://github.com/oxmumu3/dsh-incidental-learn) |
| **Dot 记忆总线** (`@oxmumu3/dot-memory`) | 跨 AI 工具共享明文 Markdown 记忆库 | [dot-memory](https://github.com/oxmumu3/dot-memory) |
| **Super Agent** (`@oxmumu3/dsh-superagent`) | 智能任务拆单分诊与多 Worktree 派工 | [dsh-superagent](https://github.com/oxmumu3/dsh-superagent) |

</details>

License: [MIT](LICENSE) · Author: [牛村木木山](https://github.com/oxmumu3)
