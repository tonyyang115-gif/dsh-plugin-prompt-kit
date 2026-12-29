export const PLUGIN_NAME = "dsh-plugin-prompt-kit";
export const API_BASE = "/api/prompt-kit";
// 客户端使用无前导斜杠相对路径，自动适配宿主根路径并携带同源认证 Cookie
export const REL_BASE = "api/prompt-kit";

export const TEMPLATE_SCENES = [
  "writing",
  "code",
  "analysis",
  "translate",
  "teach",
  "office",
  "custom",
] as const;

export type TemplateScene = (typeof TEMPLATE_SCENES)[number];

export const SCENE_LABELS: Record<TemplateScene, string> = {
  writing: "写作",
  code: "代码",
  analysis: "分析",
  translate: "翻译",
  teach: "教学",
  office: "办公",
  custom: "自定义",
};

export const OPTIMIZE_MODES = [
  "polish",
  "structure",
  "constraints",
  "system",
  "custom",
] as const;

export type OptimizeMode = (typeof OPTIMIZE_MODES)[number];

export const OPTIMIZE_MODE_LABELS: Record<OptimizeMode, string> = {
  polish: "轻量润色",
  structure: "结构化改写",
  constraints: "补全约束",
  system: "编写系统提示词",
  custom: "自定义",
};

export type VarType = "text" | "select" | "date";

export interface ParsedVar {
  raw: string;
  key: string;
  type: VarType;
  options: string[] | null;
  defaultValue: string;
}

export interface PromptTemplate {
  id: string;
  name: string;
  description: string;
  scene: TemplateScene;
  icon: string;
  body: string;
  order: number;
  enabled: boolean;
  starred: boolean;
  source: "builtin" | "user";
  createdAt: string;
  updatedAt: string;
}

/** 模板的一次历史快照：回滚时用它覆盖模板的可编辑字段。 */
export interface TemplateRevision {
  revisionId: string;
  name: string;
  description: string;
  scene: TemplateScene;
  icon: string;
  body: string;
  savedAt: string;
}

export interface ModelRef {
  provider: string;
  model: string;
}

export interface OptimizeModelOption {
  provider: string;
  model: string;
  label: string;
  providerName: string;
  isReasoning?: boolean;
}

export interface PromptKitState {
  version: 1;
  mruIds: string[];
  lastOptimizeMode: OptimizeMode;
  optimizeModel: ModelRef | null;
  /** agentPreset id → 置顶的模板 id（按序）。 */
  presetBindings: Record<string, string[]>;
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

export interface BootstrapPayload {
  ok: true;
  plugin: string;
  dataDir: string;
  templates: PromptTemplate[];
  state: PromptKitState;
  models: OptimizeModelOption[];
}

export interface OptimizeRequest {
  sessionId: string;
  draft: string;
  draftRev: number;
  mode: OptimizeMode;
  customInstruction?: string;
  prevOutput?: string;
  feedback?: string;
  round?: number;
  modelOverride?: ModelRef | null;
}

export type OptimizeFinishReason = "stop" | "max-tokens" | "aborted" | "error";

export type OptimizeStreamEvent =
  | {
      type: "meta";
      provider: string;
      model: string;
      isReasoningFiltered: boolean;
      draftRev: number;
      round: number;
    }
  | { type: "delta"; text: string }
  | {
      type: "done";
      finishReason: OptimizeFinishReason;
      truncated: boolean;
      error?: string;
    };
