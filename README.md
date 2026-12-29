# DSH Prompt Kit (`dsh-plugin-prompt-kit`)

DeepSeek Harness（DSH）提示词助手原生插件，提供**场景模板库**与**草稿流式优化**能力，兼容 `dsh >= 0.2.2-rc.1 < 0.3.0-0`。

## 核心能力

- **统一工具行入口**：在输入框左侧工具行并排提供「提示词库」与「提示词优化」，新会话与普通会话位置一致，不占用右侧工具栏及底栏配额区域。
- **提示词库与内联变量**：支持模糊搜索、场景筛选、收藏、最近使用（MRU）、新建/编辑/停用/删除、实时高亮预览与变量表单，以及 JSON 导出/导入（含 schema 校验与幂等去重）。
- **斜杠命令触发**：在输入框键入 `/` 快速检索并选择模板；纯文本直接替换触发词，含变量模板自动弹出变量表单。
- **草稿流式优化**：支持 5 档模式（轻量润色 / 结构化改写 / 补全约束 / 编写系统提示词 / 自定义）、独立模型切换、思考链（`reasoning-delta`）过滤、双栏差异对比（轻量润色默认开启，其余默认关闭）、单轮追问微调与中断取消。
- **安全写回与撤销**：尊重草稿版本、只读状态与引用结构（`@` 引用 chip / 引用块）；纯文本追加支持原生 `Cmd/Ctrl+Z`，整段替换前二次确认并弹出 12 秒撤销提示条（动态锚定在输入框上方 12px，用户续编后拒绝误覆盖并提供复制原稿）。
- **版本历史与预设置顶**：用户模板原地编辑自动保留最近 20 条历史快照并支持可撤销回滚；按当前会话 `agentPreset` 置顶绑定模板组（仅作用于提示词库面板）。

## 安装方式

### 使用分发安装包（`.tgz`）

安装到 **Desktop**（需先打开过一次 Desktop 并完全退出）：

```bash
dsh plugin --profile desktop add file:/path/to/dsh-plugin-prompt-kit-0.2.0.tgz
```

安装到 **Web**：

```bash
dsh plugin --profile web add file:/path/to/dsh-plugin-prompt-kit-0.2.0.tgz
```

### 本地开发链接

```bash
dsh plugin --profile desktop add link:/path/to/dsh-plugin-prompt-kit
```

## 内联变量语法

内置与用户模板共用同一套解析器：

| 语法 | 控件类型 | 说明 |
|---|---|---|
| `{{变量名}}` | 文本输入 | 留空时保留占位符写入 |
| `{{变量名:默认值}}` | 文本输入 | 预填默认值 |
| `{{变量名:选项1\|选项2\|选项3}}` | 下拉选择 | 默认选中第一项 |
| `{{变量名:date}}` | 日期选择器 | `date` 大小写不敏感 |

## 数据持久化

所有模板与偏好以单文件 JSON 原子写入本地目录（不污染会话历史）：

- `~/.dsh/plugins/prompt-kit/templates.json`（或 `$DSH_HOME/plugins/prompt-kit/`）
- `~/.dsh/plugins/prompt-kit/state.json`
- `~/.dsh/plugins/prompt-kit/history.json`（用户模板版本历史，单模板上限 20 条）

## 开发与打包

```bash
npm run typecheck   # 严格模式类型检查（覆盖 src/**/*.ts 与 src/**/*.tsx）
npm run build       # 构建宿主 lib/index.js 与客户端 lib/client.js
mkdir -p dist && npm pack --pack-destination ./dist
```

## 许可

MIT
