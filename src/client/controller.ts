import type {
  ModelRef,
  OptimizeMode,
  OptimizeModelOption,
  PresetInfo,
  PromptKitState,
  PromptTemplate,
  TemplateRevision,
} from "../shared/types.ts";
import { promptKitApi } from "./api.ts";

export interface SessionInputBinding {
  sessionId: string;
  getState: () => {
    draft: string;
    draftRev: number;
    phase: string;
    occurrences: readonly unknown[];
  };
  captureInsertion: () => { start: number; end: number; draftRev: number };
  insertText: (text: string, span: { start: number; end: number; draftRev: number }) => boolean;
  setDraft: (text: string) => void;
  nativeAppend?: (text: string) => boolean;
  isBlocked?: () => boolean;
  focus?: () => void;
}

export type PanelKind = "closed" | "lib" | "opt" | "edit";

export interface ConfirmDialogState {
  title: string;
  detail: string;
  confirmLabel: string;
  onConfirm: () => void;
}

export interface ToastNotice {
  message: string;
  canUndo: boolean;
  copyText?: string;
  copyLabel?: string;
  seq: number;
}

export interface ControllerSnapshot {
  panel: PanelKind;
  activeSessionId: string | null;
  templates: PromptTemplate[];
  state: PromptKitState;
  models: OptimizeModelOption[];
  loading: boolean;
  loaded: boolean;
  loadError: string | null;
  selectedTemplateId: string | null;
  editingTemplate: PromptTemplate | null;
  slashSpan: { start: number; end: number; draftRev: number } | null;
  confirmDialog: ConfirmDialogState | null;
  toast: ToastNotice | null;
  lastOptBackup: { sessionId: string; oldDraft: string; afterDraft: string } | null;
  presets: PresetInfo[];
  presetId: string | null;
  history: { templateId: string; revisions: TemplateRevision[] } | null;
}

type Listener = () => void;

const DEFAULT_STATE: PromptKitState = {
  version: 1,
  mruIds: [],
  lastOptimizeMode: "structure",
  optimizeModel: null,
  presetBindings: {},
};

/**
 * 全局单实例控制器：让 input.left、input.right 与 `/` 斜杠源共享同一弹窗、撤销 Toast 与缓存。
 */
export class PromptKitController {
  private readonly bindings = new Map<string, SessionInputBinding>();
  private readonly listeners = new Set<Listener>();
  private undoSnapshot: { sessionId: string; oldDraft: string; afterDraft: string } | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private loadPromise: Promise<void> | null = null;
  private noticeSeq = 0;

  private snap: ControllerSnapshot = {
    panel: "closed",
    activeSessionId: null,
    templates: [],
    state: DEFAULT_STATE,
    models: [],
    loading: false,
    loaded: false,
    loadError: null,
    selectedTemplateId: null,
    editingTemplate: null,
    slashSpan: null,
    confirmDialog: null,
    toast: null,
    lastOptBackup: null,
    presets: [],
    presetId: null,
    history: null,
  };

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ControllerSnapshot => this.snap;

  private emit(patch: Partial<ControllerSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  registerBinding(binding: SessionInputBinding): () => void {
    this.bindings.set(binding.sessionId, binding);
    return () => {
      if (this.bindings.get(binding.sessionId) === binding) {
        this.bindings.delete(binding.sessionId);
      }
    };
  }

  getBinding(sessionId: string | null): SessionInputBinding | undefined {
    if (!sessionId) return undefined;
    return this.bindings.get(sessionId);
  }

  ensureLoaded(force = false): Promise<void> {
    if (this.snap.loaded && !force) return Promise.resolve();
    // 并发调用共享同一个加载 Promise，避免首次输入 `/` 连续敲字时返回空列表
    if (this.loadPromise && !force) return this.loadPromise;

    this.emit({ loading: true, loadError: null });
    const run = (async () => {
      try {
        const payload = await promptKitApi.bootstrap();
        const firstEnabled = payload.templates.find((t) => t.enabled)?.id ?? payload.templates[0]?.id ?? null;
        this.emit({
          templates: payload.templates,
          state: payload.state,
          models: payload.models,
          loading: false,
          loaded: true,
          loadError: null,
          selectedTemplateId:
            this.snap.selectedTemplateId && payload.templates.some((t) => t.id === this.snap.selectedTemplateId)
              ? this.snap.selectedTemplateId
              : firstEnabled,
        });
      } catch (err) {
        this.emit({
          loading: false,
          loadError: err instanceof Error ? err.message : String(err),
        });
      }
    })();

    run.finally(() => {
      if (this.loadPromise === run) this.loadPromise = null;
    });
    this.loadPromise = run;
    return run;
  }

  openLibrary(
    sessionId: string,
    options?: {
      templateId?: string;
      slashSpan?: { start: number; end: number; draftRev: number } | null;
    },
  ): void {
    void this.ensureLoaded();
    // 切换会话先清掉上一个会话的 preset，避免新会话短暂沿用旧置顶
    const switched = this.snap.activeSessionId !== sessionId;
    this.emit({
      panel: "lib",
      activeSessionId: sessionId,
      editingTemplate: null,
      slashSpan: options?.slashSpan ?? null,
      ...(switched ? { presets: [], presetId: null } : {}),
      ...(options?.templateId ? { selectedTemplateId: options.templateId } : {}),
    });
    void this.refreshPresets(sessionId);
  }

  /**
   * 查询当前会话的 agentPreset 与其绑定的模板组；宿主未提供该服务时降级为无置顶。
   */
  async refreshPresets(sessionId: string): Promise<void> {
    if (!sessionId) return;
    try {
      const payload = await promptKitApi.getPresets(sessionId);
      // 慢请求返回时若已切到别的会话，丢弃结果避免串台
      if (this.snap.activeSessionId !== sessionId) return;
      this.emit({
        presets: payload.presets,
        presetId: payload.current,
        state: { ...this.snap.state, presetBindings: payload.presetBindings ?? {} },
      });
    } catch {
      if (this.snap.activeSessionId !== sessionId) return;
      this.emit({ presets: [], presetId: null });
    }
  }

  isPresetBound(templateId: string): boolean {
    const presetId = this.snap.presetId;
    if (!presetId) return false;
    return (this.snap.state.presetBindings[presetId] ?? []).includes(templateId);
  }

  async togglePresetBinding(templateId: string): Promise<void> {
    const presetId = this.snap.presetId;
    if (!presetId) {
      this.showNotice("当前会话没有绑定 agentPreset");
      return;
    }
    const prevBindings = this.snap.state.presetBindings;
    const current = prevBindings[presetId] ?? [];
    const nextIds = current.includes(templateId)
      ? current.filter((id) => id !== templateId)
      : [...current, templateId];
    const nextBindings: Record<string, string[]> = { ...prevBindings, [presetId]: nextIds };
    if (nextIds.length === 0) delete nextBindings[presetId];

    this.emit({ state: { ...this.snap.state, presetBindings: nextBindings } });
    try {
      const res = await promptKitApi.updateState({ presetBindings: nextBindings });
      this.emit({ state: res.state });
      this.showNotice(nextIds.includes(templateId) ? "已置顶到当前预设" : "已从当前预设移除");
    } catch (err) {
      this.emit({ state: { ...this.snap.state, presetBindings: prevBindings } });
      this.showNotice(err instanceof Error ? err.message : String(err));
    }
  }

  async openHistory(templateId: string): Promise<void> {
    try {
      const res = await promptKitApi.getHistory(templateId);
      this.emit({ history: { templateId, revisions: res.revisions } });
    } catch (err) {
      this.showNotice(err instanceof Error ? err.message : String(err));
    }
  }

  closeHistory(): void {
    this.emit({ history: null });
  }

  async rollbackTemplate(revisionId: string): Promise<void> {
    const history = this.snap.history;
    if (!history) return;
    try {
      const res = await promptKitApi.rollbackTemplate(history.templateId, revisionId);
      this.emit({
        templates: res.templates,
        selectedTemplateId: res.template.id,
        history: null,
      });
      this.showNotice(`已回滚到历史版本：${res.template.name}`);
    } catch (err) {
      this.showNotice(err instanceof Error ? err.message : String(err));
    }
  }

  openOptimizer(sessionId: string): void {
    void this.ensureLoaded();
    this.emit({
      panel: "opt",
      activeSessionId: sessionId,
      editingTemplate: null,
      slashSpan: null,
    });
  }

  openEditor(template: PromptTemplate | null): void {
    this.emit({
      panel: "edit",
      editingTemplate: template,
    });
  }

  selectTemplate(id: string | null): void {
    this.emit({ selectedTemplateId: id });
  }

  setTemplates(templates: PromptTemplate[], selectId?: string | null): void {
    this.emit({
      templates,
      ...(selectId !== undefined ? { selectedTemplateId: selectId } : {}),
    });
  }

  setState(state: PromptKitState): void {
    this.emit({ state });
  }

  openConfirm(dialog: ConfirmDialogState): void {
    this.emit({ confirmDialog: dialog });
  }

  closeConfirm(): void {
    this.emit({ confirmDialog: null });
  }

  async updateState(patch: Partial<PromptKitState>): Promise<void> {
    const optimistic: PromptKitState = {
      ...this.snap.state,
      ...patch,
    };
    this.emit({ state: optimistic });
    try {
      const res = await promptKitApi.updateState(patch);
      this.emit({ state: res.state });
    } catch {
      // 偏好写盘失败不打断当前操作
    }
  }

  recordMru(templateId: string): void {
    const next = [templateId, ...this.snap.state.mruIds.filter((id) => id !== templateId)].slice(0, 5);
    void this.updateState({ mruIds: next });
  }

  setLastOptimizeMode(mode: OptimizeMode): void {
    void this.updateState({ lastOptimizeMode: mode });
  }

  setOptimizeModel(model: ModelRef | null): void {
    void this.updateState({ optimizeModel: model });
  }

  close(): void {
    this.emit({
      panel: "closed",
      editingTemplate: null,
      slashSpan: null,
      confirmDialog: null,
      history: null,
    });
  }

  showNotice(
    message: string,
    options?: {
      undo?: { sessionId: string; oldDraft: string; afterDraft: string };
      copyText?: string;
      copyLabel?: string;
    },
  ): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.undoSnapshot = options?.undo ?? null;
    const persistent = Boolean(options?.undo || options?.copyText);
    this.emit({
      toast: {
        message,
        canUndo: Boolean(options?.undo),
        copyText: options?.copyText,
        copyLabel: options?.copyLabel,
        seq: ++this.noticeSeq,
      },
    });
    this.toastTimer = setTimeout(() => {
      this.dismissNotice();
    }, persistent ? 12000 : 3200);
  }

  dismissNotice(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.undoSnapshot = null;
    this.emit({ toast: null });
  }

  private refocus(binding: SessionInputBinding): void {
    if (!binding.focus) return;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => binding.focus?.());
    } else {
      binding.focus();
    }
  }

  performUndo(): void {
    const snap = this.undoSnapshot;
    if (!snap) return;
    const binding = this.bindings.get(snap.sessionId);
    if (!binding) {
      this.showNotice("当前会话已切换，无法撤销");
      return;
    }
    const state = binding.getState();
    if (state.phase !== "plain" || binding.isBlocked?.()) {
      // 会话只是临时只读，保留原撤销快照以便解锁后仍可撤销
      this.showNotice("会话正忙或已锁定（编辑器只读），暂无法撤销", { undo: snap });
      return;
    }
    // 防止用户替换后继续编辑时点撤销导致新内容丢失
    if (state.draft !== snap.afterDraft) {
      this.showNotice("草稿已继续编辑，已保留当前内容", {
        copyText: snap.oldDraft,
        copyLabel: "复制原稿",
      });
      return;
    }
    binding.setDraft(snap.oldDraft);
    this.dismissNotice();
    this.refocus(binding);
    this.showNotice("已恢复原草稿");
  }

  restoreLastOptBackup(sessionId: string): void {
    const backup = this.snap.lastOptBackup;
    if (!backup || backup.sessionId !== sessionId) return;
    const binding = this.bindings.get(sessionId);
    if (!binding) return;
    const state = binding.getState();
    if (state.phase !== "plain" || binding.isBlocked?.()) {
      this.showNotice("会话正忙或已锁定（编辑器只读），暂无法恢复", {
        undo: this.undoSnapshot ?? undefined,
      });
      return;
    }
    if (state.draft !== backup.afterDraft) {
      this.showNotice("草稿已继续编辑，已保留当前内容", {
        copyText: backup.oldDraft,
        copyLabel: "复制原稿",
      });
      return;
    }
    binding.setDraft(backup.oldDraft);
    this.emit({ lastOptBackup: null });
    this.close();
    this.refocus(binding);
    this.showNotice("已恢复上次覆盖前的草稿");
  }

  /**
   * 严格按 DSH Lexical 契约安全写回：
   * - setDraft 底层无 phase 守卫，这里主动校验 phase === 'plain' 与 expectedDraftRev / requireEmpty；
   * - append 使用文末零宽 span 调 insertText，避免覆盖用户当前选中文本，且保留原生 Cmd/Ctrl+Z；
   * - insert / span 使用选区或触发 span 调 insertText；
   * - fill / replace 校验 occurrences.length === 0，记录 afterDraft 并在撤销时防止覆盖后续编辑。
   */
  applyWrite(options: {
    sessionId: string;
    text: string;
    mode: "fill" | "append" | "insert" | "replace" | "span";
    span?: { start: number; end: number; draftRev: number } | null;
    expectedDraftRev?: number;
    requireEmpty?: boolean;
    templateId?: string;
    isOptimizeReplace?: boolean;
  }): { ok: boolean; error?: string } {
    const binding = this.bindings.get(options.sessionId);
    if (!binding) {
      return { ok: false, error: "当前会话不可用" };
    }
    const state = binding.getState();
    if (state.phase !== "plain" || binding.isBlocked?.()) {
      this.showNotice("当前会话处于只读态，无法写入草稿");
      return { ok: false, error: "当前会话处于只读态，无法写入草稿" };
    }
    if (options.expectedDraftRev !== undefined && state.draftRev !== options.expectedDraftRev) {
      return { ok: false, error: "草稿已变更，请重新确认后再写入" };
    }
    if (options.requireEmpty && state.draft.trim().length > 0) {
      return { ok: false, error: "草稿已不再为空，请改用追加或替换" };
    }
    const text = options.text;
    if (!text.trim()) {
      return { ok: false, error: "写入内容为空" };
    }

    const oldDraft = state.draft;

    if (options.mode === "append") {
      const insertPayload = oldDraft.length > 0 && !oldDraft.endsWith("\n") ? `\n\n${text}` : text;

      if (state.occurrences.length === 0) {
        // 无 @ 引用时先尝试文末零宽 span（纯文本可保留原生 Cmd/Ctrl+Z）；
        // 若因隐藏 QuoteNode 导致坐标越界返回 false，仅在 draftRev 未变时回退宿主原生 append
        const endSpan = { start: oldDraft.length, end: oldDraft.length, draftRev: state.draftRev };
        if (binding.insertText(insertPayload, endSpan)) {
          if (options.templateId) this.recordMru(options.templateId);
          this.close();
          this.refocus(binding);
          this.showNotice("已追加到草稿末尾（支持 Cmd/Ctrl+Z 撤销）");
          return { ok: true };
        }
        if (binding.getState().draftRev !== state.draftRev) {
          return { ok: false, error: "草稿已变更，请重新确认后再追加" };
        }
        if (binding.nativeAppend?.(text)) {
          if (options.templateId) this.recordMru(options.templateId);
          this.close();
          this.refocus(binding);
          this.showNotice("已追加到草稿末尾（已保留引用结构）");
          return { ok: true };
        }
        return { ok: false, error: "草稿含引用块或已变更，暂无法追加，请直接复制" };
      }

      // 含 @ 引用时只允许宿主原生 append；失败绝不回退光标处插入以免误插正文中段
      if (binding.nativeAppend?.(text)) {
        if (options.templateId) this.recordMru(options.templateId);
        this.close();
        this.refocus(binding);
        this.showNotice("已追加到草稿末尾（已保留引用结构）");
        return { ok: true };
      }
      return { ok: false, error: "含引用草稿追加失败，已保留原稿，请点击复制" };
    }

    if (options.mode === "insert") {
      if (state.occurrences.length > 0) {
        return { ok: false, error: "草稿包含 @ 引用 chip，禁止选区替换，请改用「追加到末尾」或「复制」" };
      }
      const span = binding.captureInsertion();
      if (!binding.insertText(text, span)) {
        return { ok: false, error: "草稿已变更，请重试" };
      }
      if (options.templateId) this.recordMru(options.templateId);
      this.close();
      this.refocus(binding);
      this.showNotice(
        span.start !== span.end
          ? "已替换选中内容（支持 Cmd/Ctrl+Z 撤销）"
          : "已插入光标处（支持 Cmd/Ctrl+Z 撤销）",
      );
      return { ok: true };
    }

    if (options.mode === "span") {
      const span = options.span ?? binding.captureInsertion();
      if (!binding.insertText(text, span)) {
        return { ok: false, error: "草稿已变更，请重试" };
      }
      if (options.templateId) this.recordMru(options.templateId);
      this.close();
      this.refocus(binding);
      this.showNotice("已替换触发指令（支持 Cmd/Ctrl+Z 撤销）");
      return { ok: true };
    }

    if (state.occurrences.length > 0) {
      return { ok: false, error: "草稿包含 @ 引用 chip，请改用「追加到末尾」或「复制」" };
    }

    binding.setDraft(text);
    const afterDraft = text;
    if (options.templateId) this.recordMru(options.templateId);
    if (options.isOptimizeReplace) {
      this.emit({ lastOptBackup: { sessionId: options.sessionId, oldDraft, afterDraft } });
    }
    this.close();
    this.refocus(binding);
    this.showNotice(
      options.mode === "replace" ? "已替换草稿 · 点击右侧撤销" : "已填入草稿 · 点击右侧撤销",
      { undo: { sessionId: options.sessionId, oldDraft, afterDraft } },
    );
    return { ok: true };
  }
}

export const promptKitController = new PromptKitController();
