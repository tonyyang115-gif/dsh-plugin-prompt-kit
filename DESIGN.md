# `dsh-plugin-prompt-kit` 整体技术与 UI 完整方案（定稿）

> **适用宿主**：DeepSeek Harness（DSH）`>=0.2.2-rc.1 <0.3.0-0`  
> **配套交互原型**：[prompt-kit-v2.html](file:///Users/tonyyang/Documents/DSH/dsh-plugin-prompt-kit/prototype/prompt-kit-v2.html)  
> **文档状态**：M1–M3 设计与交付基线；最新写回与交互细节以 `src/` 源码为准

---

## 一、定位与范围

`dsh-plugin-prompt-kit` 为 DSH 提供两项非侵入式能力：

1. **场景模板快速填入**：通过统一工具行入口或 `/` 斜杠指令浏览、搜索、填写变量并将提示词模板写入输入框。
2. **草稿流式优化覆盖**：对当前输入框草稿按模式流式改写，支持双栏差异对照、单轮追问微调、一键替换/追加与即时撤销。

插件不修改 composer 本体，不接管消息提交流程，模板与状态独立持久化，不污染会话历史。

### 范围边界

| 本阶段交付（M1–M2） | 明确不做 |
|---|---|
| `input.left`（提示词库）与 `input.right`（优化）统一工具行入口 | 异步多维自动打分 |
| 统一 Portal 居中轻模态双 Tab 浮层（提示词库 / 优化草稿） | 双版本 A/B 同时生成 |
| 内联变量语法、同屏变量表单、MRU 最近使用、JSON 显式导入导出 | 输入框右键菜单扩展 |
| 宿主 `ctx.llm.prepareCall()` SSE 流式优化、5 档模式、模型下拉切换、追问微调 | DOM `innerText` / native setter 兜底注入 |
| `/` 斜杠命令触发源、引用与只读态保护、12 秒底部撤销 Toast | `storageDomain` + `*.md` 自动双写镜像、云同步 |

---

## 二、总体架构与挂载拓扑

```mermaid
flowchart TB
  subgraph Client["浏览器客户端（window.__ModuleLoader__）"]
    direction TB
    L["conversation.input.left<br/>「提示词库」紧凑按钮"]
    R["conversation.input.right<br/>「✦ 优化」紧凑按钮"]
    SL["inputTriggers.registerSource<br/>「/」斜杠候选源"]
    CTRL["单实例 Portal 控制器<br/>共享弹窗状态与草稿门控"]
    MODAL["document.body Portal 浮层<br/>03 提示词库 / 04 优化草稿"]
    TOAST["底部 12s 撤销 Toast<br/>主撤销路径"]
    L --> CTRL
    R --> CTRL
    SL --> CTRL
    CTRL --> MODAL
    MODAL -->|"InputActions 安全写回"| TOAST
  end

  subgraph Auth["宿主鉴权边界"]
    API["ctx.connection.fetch.register<br/>/api/prompt-kit/*（GET / POST）"]
  end

  subgraph Host["DSH Node 宿主插件"]
    direction TB
    IDX["src/index.ts<br/>inject: connection, agents, llm"]
    STORE["src/server/store.ts<br/>单一真相源原子存储"]
    OPT["src/server/optimizer.ts<br/>5 档指令 + 保真护栏 + 流式过滤"]
    FS[("~/.dsh/plugins/prompt-kit/<br/>templates.json / state.json")]
    LLM["ctx.llm.prepareCall()<br/>仅转发 text-delta"]
    AG["ctx.agents<br/>get(id)?.model.current()"]
    IDX --> STORE --> FS
    IDX --> OPT
    OPT --> AG
    OPT --> LLM
  end

  MODAL <-->|"JSON / SSE（含 AbortSignal）"| API
  API --> IDX
```

### 挂载点与宿主契约

| 用途 | 挂载点 / 服务 | kind / scope | 行为说明 |
|---|---|---|---|
| 提示词库入口 | `conversation.input.left` | `list / session` | 位于工具行左侧（`+`、权限、计划右侧），Hero 新会话与普通会话恒定同位渲染 |
| 优化草稿入口 | `conversation.input.right` | `list / session` | 紧邻模型选择器左侧；空草稿或只读态自动置灰禁用 |
| 斜杠命令源 | `ctx.inputTriggers.registerSource` | session | 键入 `/` 唤出匹配模板，支持场景名展开 |
| 浮层与确认框 | `ReactDOM.createPortal(..., document.body)` | 全局单实例 | 居中轻模态浮层（`width: min(860px, calc(100vw - 28px))`，`height: min(570px, calc(100dvh - 88px))`），带轻遮罩、点击外部与 `Esc` 逐层关闭、弹窗内 `Tab` 焦点陷阱 |
| 会话输入面 | Slot 注入 Props | session | 使用宿主提供的 `sessionId`、`useInput: SnapshotSelectorHook<InputState>`、`inputActions: InputActions` |

**刻意留空的宿主槽位**：不注册 `conversation.hero.options`（留给宿主与记忆等生态插件）、不注册 `conversation.composer.dock`（留给宿主 `ContextMeter` 与订阅配额徽章等组件，避免单行无换行 flex 溢出）、不使用 `conversation.composer`（避免整体接管 composer）。

---

## 三、UI 与交互规格

完整视觉与可点击交互以 [prompt-kit-v2.html](file:///Users/tonyyang/Documents/DSH/dsh-plugin-prompt-kit/prototype/prompt-kit-v2.html) 为准，正式组件使用 React + CSS Modules 复刻。

### 3.1 设计 Token 映射表（对齐 DSH `--dsw-*`）

插件样式一律引用 `--pk-*` 语义变量并映射到宿主 `--dsw-*` Token，自动跟随浅色、深色及第三方主题切换；深色覆写门控统一使用宿主标准选择器 `body[data-ds-dark-theme]`（非 `:root.dark`）：

| 插件变量 | 映射表达式（含 fallback） | 用途 |
|---|---|---|
| `--pk-bg` | `var(--dsw-alias-bg-base, #fff)` | 页面与基础底色 |
| `--pk-side` | `var(--dsw-specific-sidebar-fill, #f7f8fa)` | 侧栏底色 |
| `--pk-panel` | `var(--dsw-specific-menu, #fff)` | 浮层面板、下拉菜单、输入框背景 |
| `--pk-surface` | `var(--dsw-alias-bg-module-platform, #f6f8fb)` | 左侧浏览栏、预览区、徽章底色（亮 `245,246,247` / 暗 `53,54,56`） |
| `--pk-input` | `var(--dsw-specific-input-major, #fff)` | composer 卡片背景 |
| `--pk-hover` | `var(--dsw-alias-interactive-bg-hover, #edf0f5)` | 悬停背景 |
| `--pk-selected` | `var(--dsw-alias-interactive-bg-active, #eaf1ff)` | 模板列表选中态 |
| `--pk-ink` | `var(--dsw-alias-label-primary, #171b24)` | 标题与主文字 |
| `--pk-text` | `var(--dsw-alias-label-secondary, #323943)` | 正文与按钮文字 |
| `--pk-sub` | `var(--dsw-alias-label-tertiary, #606975)` | 次要说明与图标 |
| `--pk-muted` | `var(--dsw-alias-label-caption, #7a8391)` | 占位符与弱提示 |
| `--pk-line` | `var(--dsw-alias-border-l1, #e5e8ee)` | 面板内部分隔线 |
| `--pk-stroke` | `var(--dsw-alias-border-l2, #dbe0e8)` | 输入框与按钮描边 |
| `--pk-accent` | `var(--dsw-alias-state-business-primary, #3569db)` | 强调色、激活 Tab、变量高亮文字 |
| `--pk-soft` | `var(--dsw-alias-state-business-tertiary, #edf4ff)` | 浅蓝强调底色、激活态芯片、变量高亮底色 |
| `--pk-highlight` | `var(--dsw-alias-state-business-tertiary, #e2edff)` | 预览区已填变量高亮底色 |
| `--pk-primary` | `var(--dsw-alias-button-info-fill, #3569db)` | 主按钮背景 |
| `--pk-primary-hover` | `var(--dsw-alias-button-info-hover, #285bc8)` | 主按钮悬停 |
| `--pk-add` | `var(--dsw-alias-file-diff-added-bg, #e0f5eb)` | Diff 新增底色 / 成功徽章底色 |
| `--pk-success` | `#137350`（暗色 `#76d9ad`） | Diff 新增文字 / 成功状态色（保留高对比正文色） |
| `--pk-del` | `var(--dsw-alias-file-diff-deleted-bg, #fce8e7)` | Diff 删除底色 |
| `--pk-red` | `#ae4241`（暗色 `#ffa29e`） | Diff 删除文字 / 危险操作色（保留高对比正文色） |
| `--pk-warn` | `var(--dsw-alias-state-warn-tertiary, #fff5e4)` | 警告提示底色 / 未填变量底色 |
| `--pk-amber` | `#925012`（暗色 `#ffc67d`） | 警告提示文字 / 未填变量文字（保留高对比正文色） |
| `--pk-toast` | `var(--dsw-alias-toast-bg, #171b24)` | 底部撤销 Toast 背景 |
| `--pk-shadow-card` | `var(--dsw-elevation-soft)` | composer 卡片阴影 |
| `--pk-shadow-float` | `var(--dsw-elevation-panel)` | 居中浮层与下拉阴影 |

### 3.2 工具行入口状态矩阵

| 会话状态 | `input.left`「提示词库」 | `input.right`「✦ 优化」 | 允许的写回方式 |
|---|---|---|---|
| Hero 新会话 · 空草稿 | 可用 | 禁用（提示先输入草稿） | 填入草稿 / 复制 |
| 普通会话 · 空草稿 | 可用 | 禁用（提示先输入草稿） | 填入草稿 / 复制 |
| 普通会话 · 非空草稿 | 可用 | 可用 | 追加（默认）/ 替换选区 / 替换草稿 / 复制 |
| 含行内引用（`occurrences` 非空） | 可用 | 可用（仅允许追加或复制） | 追加到末尾 / 复制（禁用整段替换与选区覆盖） |
| 命令模式（`phase === 'claimed'`） | 可用（仅复制） | 禁用 | 禁止写回草稿 |
| 只读三态（`adjudicating \| submitting \| sending`） | 禁用 | 禁用 | 全部写回拦截 |

### 3.3 03「提示词库」面板规格

- **左侧栏（`clamp(250px, 34%, 300px)`）**：
  - 搜索框：按名称、简介、场景、正文模糊过滤；支持 `↑`/`↓` 切换选中、`Enter` 选定或跳焦首个变量框、`Cmd/Ctrl+Enter` 直接按当前默认模式写入。
  - **MRU 最近使用**（最多 3 项）：位于搜索框下方；无变量模板点击直接写入草稿，含变量模板末尾显示 `…` 并在 tooltip 标注“含变量，点击填写”，点击定位该模板并聚焦首个变量输入框。
  - 筛选栏：场景下拉（`全部场景` / `写作` / `代码` / `分析` / `翻译` / `教学` / `办公` / `自定义` / `已停用`）+ 收藏切换开关。
  - 底部键盘提示条：`↑ ↓ 切换` / `Enter 选定 / 填变量`。
- **右侧详情区**：
  - 标题行：名称、场景徽章、收藏按钮、编辑（内置模板为“另存为我的模板”）、更多操作菜单（复制为我的模板 / 停用或启用 / 用户模板删除）。
  - 正文预览：实时渲染变量替换结果，已填变量蓝底高亮，未填变量琥珀底提示。
  - 同屏变量表单：双列网格（奇数项首项占满整行），自动渲染 text / select / date 控件；存在未填变量时下方给出温和提醒：“还有 N 个未填变量，将保留占位符写入”。
  - 底部动作栏：左侧变量计数与引用保护徽章；右侧「复制」+ 动态 Split Button（斜杠触发显示「替换指令」，空草稿「填入草稿」，非空草稿「追加到末尾」；`Shift+点击` 或下拉可选「替换整个草稿」，替换非空草稿前弹确认框）。
- **新建/编辑页**：支持名称、场景、简介、正文编辑，下方实时解析并展示内联变量识别徽章（类型与选项数）；顶栏右上角 `···` 提供 JSON 导出与带 schema 校验的导入。
- **响应式（`<= 610px`）**：工具行按钮隐藏文字仅保留图标；提示词库退化为 Master-Detail 单列折叠视图，选中模板后显示「返回全部模板」。

### 3.4 04「优化草稿」面板规格

- **5 档收敛模式**：`轻量润色`、`结构化改写`、`补全约束`、`编写系统提示词`、`自定义`（选中自定义时展开单行要求输入框）。
- **顶栏模型选择器**：可交互下拉按钮，默认「跟随会话」，可选已配置的专用快速模型（持久化到 `state.json`）。选中思考模式模型时，状态栏显式提示“服务端已过滤 `reasoning-delta` 思考链，仅输出正文；润色任务建议改用快速模型”。
- **双栏对比区与智能默认 Diff**：
  - 仅「轻量润色」默认开启「标出改动」；「结构化改写」「补全约束」「编写系统提示词」「自定义」默认**关闭**，减少整段重排时的红绿噪点，用户可随时手动切换开关。
  - `source.length + output.length > 3600` 时自动关闭并禁用词级 Diff；工程实现使用 Myers Diff 或按句/行分块比对，避免大文本 $O(m \cdot n)$ 主线程卡顿。
- **单轮轻量追问微调**：生成完毕且原始草稿未变动时，对比区下方展开追问输入条，支持基于当前优化结果继续微调并显示轮次徽章（如 `第 2 轮`）。
- **状态与保护提示**：
  - 「编写系统提示词」模式提示：“填入后仍为用户草稿，不会修改当前助手的系统指令”。
  - 流式过程中若检测到 `draftRev` 变更，提示“原始草稿已修改，请重新生成或仅复制当前结果”，并禁用追加/替换。
  - 含 `@引用`（`occurrences` 非空）时禁用「替换草稿」，仅开放「追加到末尾」与「复制」。
- **底部动作栏**：「重新生成 / 停止」、存在上次覆盖快照时显示「恢复上一版」、右侧「复制」「追加到末尾」「替换草稿」。

### 3.5 Lexical 写回与撤销契约

- **写回前置门控**：`setDraft` 底层无 `phase` 守卫，插件必须在写回前主动校验 `state.phase === 'plain'` 且 `draftRev` 与捕获快照一致；整段替换前检查 `state.occurrences.length === 0`。
- **写入路径与撤销策略**：
  - **追加或斜杠替换触发词**：`const span = inputActions.captureInsertion()` → `inputActions.insertText(text, span)`（底层 `insertAsyncText` 使用 `tag: "paste"`，**产生独立 undo 步，原生支持 `Cmd/Ctrl+Z`**）；返回 `false` 时提示草稿已变更并保留浮层不丢内容。写入后仅弹轻量完成提示，无需挂载撤销 Toast。
  - **空草稿填入或用户确认整段替换**：`inputActions.setDraft(text)`（底层使用 `tag: "history-merge"`，无法通过 `Cmd/Ctrl+Z` 独立撤销）。**因此整段替换后弹出 12 秒底部撤销 Toast**（点击「撤销」回写覆盖前快照），并在优化面板保留「恢复上一版」快捷按钮。
- **光标策略**：不做 `setSelectionRange` 强定位变量（`setDraft` 写入后光标落文末），不劫持 `Cmd/Ctrl+Z`。

---

## 四、数据模型、内联变量语法与单一真相源存储

### 4.1 核心 TypeScript 接口（`src/shared/types.ts`）

```ts
export type OptimizeMode = 'polish' | 'structure' | 'constraints' | 'system' | 'custom';
export type VarType = 'text' | 'select' | 'date';
export type TemplateScene = 'writing' | 'code' | 'analysis' | 'translate' | 'teach' | 'office' | 'custom';

export interface ParsedVar {
  raw: string;
  key: string;
  type: VarType;
  options: string[] | null;
  defaultValue: string;
}

export interface PromptTemplate {
  id: string;                 // 稳定 slug 或 nanoid
  name: string;               // 1–36 字符
  description: string;        // 1–80 字符，列表唯一可见说明
  scene: TemplateScene;
  icon: string;
  body: string;               // 纯文本，内联变量语法
  order: number;
  enabled: boolean;           // 停用不删除
  starred: boolean;
  source: 'builtin' | 'user';
  createdAt: string;          // ISO-8601
  updatedAt: string;
}

export interface TemplateRevision {
  revisionId: string;
  name: string;
  description: string;
  scene: TemplateScene;
  icon: string;
  body: string;
  savedAt: string;
}

export interface PresetInfo {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  broken?: string;
}

export interface PresetsPayload {
  ok: true;
  available: boolean;
  presets: PresetInfo[];
  current: string | null;
  presetBindings: Record<string, string[]>;
}

export interface PromptKitState {
  version: 1;
  mruIds: string[];           // 最多保留 3–5 项
  lastOptimizeMode: OptimizeMode;
  optimizeModel: {            // null 表示跟随当前会话
    provider: string;
    model: string;
  } | null;
  presetBindings: Record<string, string[]>; // agentPreset id -> 置顶模板 id 列表（按序）
}

export interface OptimizeRequest {
  sessionId: string;
  draft: string;
  draftRev: number;
  mode: OptimizeMode;
  customInstruction?: string;
  prevOutput?: string;        // 追问微调时携带上一轮输出
  feedback?: string;          // 追问微调意见
  round?: number;
  modelOverride?: { provider: string; model: string } | null;
}

export type OptimizeStreamEvent =
  | { type: 'meta'; provider: string; model: string; isReasoningFiltered: boolean; draftRev: number; round: number }
  | { type: 'delta'; text: string }
  | { type: 'done'; finishReason: 'stop' | 'max-tokens' | 'aborted' | 'error'; truncated: boolean; error?: string };
```

### 4.2 内联变量语法规范

内置模板与用户模板共用同一套解析器（`src/shared/vars.ts`），能力完全对等：

| 语法 | 解析结果 | 表单控件 |
|---|---|---|
| `{{变量名}}` | `type: 'text', defaultValue: ''` | 单行文本输入 |
| `{{变量名:默认值}}` | `type: 'text', defaultValue: '默认值'` | 带初始值单行文本输入 |
| `{{变量名:选项1\|选项2\|选项3}}` | `type: 'select', options: [...], defaultValue: '选项1'` | 下拉选择框 |
| `{{变量名:date}}` | `type: 'date', defaultValue: ''` | 日期选择器（`date` 大小写不敏感） |

- **正则**：`/\{\{([^{}\n]+)\}\}/g`（不跨行匹配）。
- **同名去重优先级**：同一 `key` 出现多次时，保留定义更丰富的 token（`select` / `date` / 带默认值优先于裸 `{{key}}`）。
- **未填变量处理**：输出时保留 `{{key}}` 占位符原样，不替换为空串或 `undefined`。

### 4.3 单一真相源本地存储

- **目录**：`~/.dsh/plugins/prompt-kit/`（优先复用 `@deepseek-ai/dsh-home-paths` 解析 `DSH_HOME`）。
- **文件**：
  - `templates.json`：`{ version: 1, templates: PromptTemplate[] }`（首次启动时种子化内置模板）。
  - `state.json`：`PromptKitState`。
  - `history.json`：`{ version: 1, revisions: Record<string, TemplateRevision[]> }`（单模板最新在前上限 20 条；附属状态，解析异常仅记录告警并按空历史启动，写失败不阻断主保存）。
- **写入原子性**：使用 Node 原生同目录临时文件 + `fs.rename` 原子替换（`writeFile(tmp)` → `rename(tmp, target)`），零外部依赖。
- **导入/导出**：显式 `GET /export` 与 `POST /import` 操作；导入先执行严格字段校验（非空 `name`/`body`、合法 `scene` 白名单、长度上限），校验失败拒绝写入且不污染原文件。
- **安全边界**：所有模板内容一律按纯文本存储与渲染，不解析 HTML、不执行脚本。

---

## 五、宿主服务端架构与 LLM 优化引擎

### 5.1 入口与服务注入（`src/index.ts`）

```ts
export const name = 'dsh-plugin-prompt-kit';
export const inject = ['connection', 'agents', 'llm'];
```

按最小强依赖原则，不在阶段 M1–M2 提前注入 `agentPresets`；历史未激活会话如需兜底读取模型，可按需可选接入 `sessionProjections` 的 `modelSelection` 投影（`lastUsed` / `pending`）。全部路由与清理回调统一纳入 `ctx.effect` 在插件卸载时释放。

### 5.2 HTTP / SSE 路由清单

统一通过 `ctx.connection.fetch.register` 挂载，继承宿主 `connection.admit(req)` 与 `owner` 同源鉴权链，禁止裸挂 `webServer`。为对齐 DSH 宿主习惯，统一只使用 `GET` 与 `POST`：

| 路径 | 方法 | 说明 |
|---|---|---|
| `/api/prompt-kit/bootstrap` | `GET` | 返回模板库、`PromptKitState` 与可选优化模型列表（来自 `ctx.llm.listProviders()` / `listModels()`） |
| `/api/prompt-kit/templates/save` | `POST` | 新建或更新模板（用户模板直接覆写；内置模板编辑须显式以 `source: 'user'` 另存） |
| `/api/prompt-kit/templates/toggle` | `POST` | 切换 `enabled`、`starred` 或调整 `order` |
| `/api/prompt-kit/templates/delete` | `POST` | 仅允许删除 `source === 'user'` 的模板 |
| `/api/prompt-kit/templates/export` | `GET` | 导出全量 `templates.json` |
| `/api/prompt-kit/templates/import` | `POST` | schema 校验后合并或导入用户模板 |
| `/api/prompt-kit/templates/history` | `GET` | 按 `id` 查询模板版本历史 |
| `/api/prompt-kit/templates/rollback` | `POST` | 将用户模板回滚到指定 `revisionId`（原内容压入历史，可再次撤销） |
| `/api/prompt-kit/presets` | `GET` | 查询可用 `agentPresets`、当前会话 `current` 与 `presetBindings`（`agentPresets` / `sessions` 为可选依赖，缺失时返回 `available: false` 降级） |
| `/api/prompt-kit/state` | `POST` | 更新 `mruIds`、`lastOptimizeMode`、`optimizeModel`、`presetBindings` |
| `/api/prompt-kit/optimize` | `POST` | SSE 流式优化（返回 `text/event-stream`） |

### 5.3 SSE 流式优化与防串台时序

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户 / Composer
  participant C as 客户端 OptimizePanel
  participant H as 宿主 /api/prompt-kit/optimize
  participant L as ctx.llm.prepareCall()

  U->>C: 点击「✦ 优化」（捕获 draft 与 draftRev=R）
  C->>C: 创建 AbortController，打开 Portal 浮层
  C->>H: POST OptimizeRequest（signal 绑定）
  H->>H: 解析目标模型（override 或 ctx.agents.get(sessionId)?.model.current()）
  H->>L: prepareCall({ provider, model, reasoningEffort? }, request.signal)
  L-->>H: PreparedLlmCall（绑定单代 adapter）
  H-->>C: SSE event: meta（provider/model/isReasoningFiltered/draftRev=R）
  loop 遍历 StreamChunk
    L-->>H: text-delta / reasoning-delta / finish
    alt text-delta
      H-->>C: SSE event: delta（仅转发正文增量）
    else reasoning-delta
      H->>H: 丢弃思考链，不阻塞正文
    end
  end
  H-->>C: SSE event: done（finishReason / truncated）
  C->>C: 校验当前 sessionId 与 draftRev === R
  alt 期间草稿未变且无引用保护
    U->>C: 点击「替换草稿」
    C->>U: setDraft(output) + 弹出 12s 撤销 Toast
  else 期间草稿已变更或点击停止
    C->>U: 禁用覆盖并提示重新生成 / abort 级联终止 LLM
  end
```

### 5.4 提示词工程与护栏（`src/server/optimizer.ts`）

- **输出约束**：5 档 mode 各自对应一段精简 system 指令，统一要求“仅输出优化后的提示词正文，不附加解释、寒暄或多余围栏”。追问微调时将 `prevOutput` 与 `feedback` 显式作为本轮待修改底稿传入。
- **保真约束**：原文中的 `{{var}}` 占位符、专有名词、文件路径、URL、数值与代码标识符必须原样保留；不凭空添加用户未表达的事实前提。
- **长度控制**：不设固定倍率硬截断。改为在 system 指令中按模式声明目标长度（润色≈原长；结构化/补全允许极短草稿合理扩写至 800–1500 字），服务端统一用 `maxTokens`（例如 `2048`）做防失控上限兜底；若 `finishReason === 'max-tokens'`，通过 `truncated: true` 通知前端轻提示，不暴力截断句子。
- **模型与思考链处理**：
  - 优先使用 `ctx.llm.prepareCall(config, signal)` 绑定单代 adapter 与能力元数据，防止配置热更新导致撕裂。
  - 若 `resolveModelInfo` 显示模型支持多档 `reasoningEffort`，优化请求默认选最低可用档位以压低首字延迟。
  - 流式消费时严格仅转发 `chunk.type === 'text-delta'`，过滤 `reasoning-delta`。
  - 服务端将宿主 `StreamChunk` 的 `finish.reason.kind`（含 `'tool-calls'` 等未来扩展项）映射为插件 SSE `finishReason` 时，须提供防御性 `default` 分支映射为 `'error'` 或透传异常摘要。
  - 传辅助调用 `purpose` 标识（在 `src/server/optimizer.ts` 中通过 `declare module '@deepseek-ai/dsh-llm' { interface LlmRequestPurposeMap { 'prompt-kit-optimize': true } }` 声明扩展），便于适配器与监控区分主对话请求。

---

## 六、客户端架构、构建与打包规范

### 6.1 `package.json` 关键字段

```json
{
  "name": "dsh-plugin-prompt-kit",
  "version": "0.1.0",
  "type": "module",
  "main": "lib/index.js",
  "exports": {
    ".": "./lib/index.js",
    "./client": "./lib/client.js",
    "./package.json": "./package.json"
  },
  "files": ["lib", "cordis.patch.yml", "package.json"],
  "engines": {
    "node": "^22.19.0 || >=24.0.0",
    "dsh": ">=0.2.2-rc.1 <0.3.0-0"
  },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "inject": [
        "@deepseek-ai/dsh-client-ui-slots",
        "@deepseek-ai/dsh-client-ui-conversation",
        "@deepseek-ai/dsh-client-ui-input-trigger",
        "@deepseek-ai/dsh-client-locale"
      ],
      "platform": "web"
    }
  },
  "peerDependencies": {
    "@deepseek-ai/dsh": ">=0.2.2-rc.1",
    "react": "^18.2.0",
    "react-dom": "^18.2.0"
  },
  "devDependencies": {
    "esbuild": "^0.25.0"
  },
  "scripts": {
    "build": "node scripts/build.mjs"
  }
}
```

### 6.2 `cordis.patch.yml`

```yaml
- insert:
    - id: prompt-kit
      name: 'dsh-plugin-prompt-kit'
```

### 6.3 双端构建规范（`scripts/build.mjs`）

对齐 DSH `0.2.2-rc.1` 现有插件构建范式（`esbuild`）：

- **宿主端 `lib/index.js`**：`platform: "node"`，`format: "esm"`，`target: "node22"`，`external: ["@deepseek-ai/*", "node:*"]`。
- **客户端 `lib/client.js`**：`platform: "browser"`，`format: "cjs"`，`target: "es2022"`，`jsx: "automatic"`，`external: ["react", "react-dom", "react/jsx-runtime", "@deepseek-ai/cordis"]`，并包裹宿主加载器外壳：
  ```js
  window.__ModuleLoader__.load({
    id: "dsh-plugin-prompt-kit",
    factory: (require) => {
      var module = { exports: {} };
      var exports = module.exports;
      // bundle body
      return module.exports;
    }
  });
  ```

### 6.4 客户端模块职责

- `src/client/index.tsx`：注册 `conversation.input.left`、`conversation.input.right` 与 `ctx.inputTriggers.registerSource`（仅实现 `candidates` + `onPick`：含变量返回 `'handled'` 打开 Portal 表单，无变量返回 `{ text }`，不实现 `matchSpace`；单项 `try/catch` 降级保护，单一贡献失败不影响会话界面）；维护全局单实例 Portal 控制器，使三个入口共享同一弹窗、同一 `AbortController` 与同一撤销 Toast 状态。
- `src/client/diff.ts`：轻量词级/行级 Myers Diff（中文基于 `Intl.Segmenter`），超 3600 字自动降级纯文本并排。
- `src/client/useOptimize.ts`：SSE 解析（`ReadableStream` + `TextDecoder` 按 `\n\n` 分帧）、`AbortController` 生命周期与 `draftRev` 校对。

---

## 七、工程目录、Step 0 探针、分期与已知限制

### 7.1 最终目录结构

```text
dsh-plugin-prompt-kit/
  DESIGN.md                     # 本定稿文档
  prototype/
    prompt-kit-v2.html          # 定稿可交互 UI 原型
  package.json
  cordis.patch.yml
  scripts/
    build.mjs                   # esbuild 双端打包
  src/
    index.ts                    # 宿主插件入口（inject: connection, agents, llm）
    shared/
      types.ts                  # 双端共享契约与路由常量
      vars.ts                   # 内联变量解析与模板渲染纯函数
    server/
      store.ts                  # ~/.dsh/plugins/prompt-kit/ 原子存储与 schema 校验
      optimizer.ts              # 5 档指令、prepareCall 封装、reasoning-delta 过滤
      routes.ts                 # ctx.connection.fetch.register 路由注册
      builtin.ts                # 内置场景模板种子数据
    client/
      index.tsx                 # Slot + 斜杠触发源注册与单实例控制器
      PortalModal.tsx           # 统一居中轻模态外壳、遮罩与焦点陷阱
      TemplatePanel.tsx         # 03 提示词库（MRU、筛选、变量表单、编辑、导入导出）
      OptimizePanel.tsx         # 04 优化草稿（模式、模型下拉、Diff、追问微调）
      UndoToast.tsx             # 12 秒底部撤销浮条
      diff.ts                   # 轻量 Diff 算法
      useOptimize.ts            # SSE 流式 Hook 与取消控制
      styles.css                # --pk-* -> --dsw-* Token 映射样式
```

### 7.2 Step 0：开工前 2 个必做技术探针

以下接口签名均已核对宿主源码；正式编写业务代码前，仅需在本地 DSH 运行时完成 2 项真实行为验证：

| # | 探针项 | 验证方法 | 通过标准 | 未通过时的降级方案 |
|---|---|---|---|---|
| A | SSE 透传与取消联动 | 在 `connection.fetch.register` 注册测试路由返回 `ReadableStream`（`text/event-stream`） | 客户端逐帧接收不被缓冲；客户端 `abort()` 后宿主 `request.signal.aborted` 变 `true` | 若被缓冲，改为分块轮询或检查宿主响应头透传限制 |
| B | `agents` 模型读取、`prepareCall` 与多行 `insertText` | 在多 provider（DeepSeek + 订阅/本地模型）下实测 `ctx.agents.get(sessionId)?.model.current()` + `ctx.llm.prepareCall()`；顺带验证多行草稿下 `insertText(text, { start: 0, end: draft.length, draftRev })` | 成功读取当前会话 `provider/model`，流式收到 `text-delta` 并跳过 `reasoning-delta`；确认多行全量替换是否按段拆分且坐标对齐 | 若某会话无激活 `agent`（无法取 model），回退专用模型或提示选择；`insertText` 多行异常则维持 `setDraft` + 12s 撤销 Toast |

### 7.3 分期排期与验收标准

| 阶段 | 交付范围 | 可量化验收标准 |
|---|---|---|
| **M1（模板闭环）** | 脚手架 + 双端构建 + `input.left` 入口 + `store.ts` 原子存储 + 03 提示词库（MRU、内联变量、新建/编辑/停用/收藏、JSON 导入导出）+ 安全写回（追加原生 undo + 整段替换 12s 撤销 Toast） | ① **空白新会话（已建立 session）与普通会话均恒定同位可见；无 session 启动态不渲染且无报错**；② `composer.dock` 零侵入；③ 内置/用户模板均支持 text/default/select/date；④ 重启后模板与 MRU 保留；⑤ 非法 JSON 导入被拒且原库不受影响；⑥ 含 `occurrences` 或只读三态下禁止误替换；⑦ 浅色/深色模式下各目视确认面板层级与文字对比度达标 |
| **M2（优化与斜杠闭环）** | `input.right` 入口 + `optimizer.ts` SSE 路由 + 04 优化面板（5 档模式、模型下拉、智能默认 Diff、追问微调、取消与 `draftRev` 防串台）+ `/` 斜杠触发源 | ① 16 字短草稿结构化扩写无截断；② 思考模型不把思考链输出到正文；③ 生成中改草稿或取消不会串台覆盖；④ 替换后可通过 Toast 或「恢复上一版」还原；⑤ 输入 `/` 可匹配模板且带变量项通过 `onPick -> 'handled'` 打开变量表单 |
| **M3（已完成并实机验收）** | 用户模板版本历史回滚（`history.json`、上限 20 条、可再撤销）、`agentPresets` 按预设绑定置顶模板组（**置顶范围仅作用于提示词库面板，不影响 `/` 斜杠候选排序**） | 实机验收通过：双 preset 会话切换置顶隔离、置顶后删除级联清理、编辑→回滚→再撤销（内置模板不暴露历史入口）、逐层关闭链均正常 |

### 7.4 已知边界与限制

1. **编辑器选区不可编程控制**：DSH 底层 Lexical 实例为包内私有，`InputActions` 不暴露选区 API；模板留空变量写入后光标恒落文末，依赖变量表单侧提醒补齐。
2. **原生 `Cmd/Ctrl+Z` 不可独立撤销 `setDraft`**：宿主 `setDraft` 使用 `history-merge` 标记（而追加路径 `insertText` 使用 `paste` 标记可独立撤销），因此整段替换覆盖操作以底部 12 秒撤销 Toast 或优化面板「恢复上一版」为主。
3. **引用块（`QuoteNode`）不可观测**：公开 `InputState` 仅暴露 `occurrences`（`@` 引用 chips），未包含内部 `DraftQuote` / `quotes`，因此整段替换前的自动门控仅覆盖 `occurrences`。
4. **当前会话模型无客户端主动推送**：客户端侧无法监听模型切换事件，因此每次点击「优化」时均由宿主通过 `ctx.agents.get(sessionId)?.model.current()` 即时解析，保证请求路由准确。
5. **单机本地存储**：`templates.json` 与 `state.json` 仅保存在本机 `~/.dsh/plugins/prompt-kit/`，跨设备同步需通过显式 JSON 导入/导出完成。
