import React, { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PLUGIN_NAME, SCENE_LABELS } from "../shared/types.ts";
import { parseVars } from "../shared/vars.ts";
import { promptKitController } from "./controller.ts";
import { Icon } from "./icons.tsx";
import { PortalHost, usePromptKitSnapshot } from "./PortalHost.tsx";
import { ensurePromptKitStyles } from "./styles.ts";

export const name = `${PLUGIN_NAME}-client`;
export const inject = ["slots"];

let clientCtx: any = null;

function readComposerBlock(sessionId: string): boolean {
  if (!sessionId) return false;
  try {
    const conv = clientCtx?.get?.("conversation");
    if (!conv) {
      console.warn("[prompt-kit] conversation 服务不可用，跳过 ComposerBlock 检查");
      return false;
    }
    const store = conv?.blocks?.storeFor?.(sessionId);
    return Boolean(store?.getSnapshot?.());
  } catch (err) {
    console.warn("[prompt-kit] 读取 ComposerBlock 失败:", err);
    return false;
  }
}

function nativeAppendDraft(sessionId: string, text: string): boolean {
  if (!sessionId) return false;
  try {
    const conv = clientCtx?.get?.("conversation");
    const sessions = clientCtx?.get?.("sessions");
    if (!conv || !sessions) {
      console.warn("[prompt-kit] nativeAppend 不可用：缺少 conversation 或 sessions 服务");
      return false;
    }
    const binding = sessions?.binding?.(sessionId);
    if (!conv?.input?.requestDraftInitialization || !binding) {
      console.warn("[prompt-kit] nativeAppend 不可用：未获取到 session binding");
      return false;
    }
    return conv.input.requestDraftInitialization(binding, { prompt: text, whenDraftExists: "append" }) !== "blocked";
  } catch (err) {
    console.warn("[prompt-kit] nativeAppend 执行失败:", err);
    return false;
  }
}

function focusComposer(sessionId: string): void {
  if (!sessionId) return;
  try {
    const conv = clientCtx?.get?.("conversation");
    const sessions = clientCtx?.get?.("sessions");
    const actx = sessions?.scope?.(sessionId);
    if (!conv?.input?.for || !actx) {
      console.warn("[prompt-kit] focusComposer 不可用：未获取到 session scope");
      return;
    }
    conv.input.for(actx)?.focus?.();
  } catch (err) {
    console.warn("[prompt-kit] 交还编辑器焦点失败:", err);
  }
}

function readLiveInputState(sessionId: string): {
  draft: string;
  draftRev: number;
  phase: string;
  occurrences: readonly unknown[];
} | null {
  if (!sessionId) return null;
  try {
    const conv = clientCtx?.get?.("conversation");
    const sessions = clientCtx?.get?.("sessions");
    const actx = sessions?.scope?.(sessionId);
    const snap = actx ? conv?.input?.for?.(actx)?.state?.getSnapshot?.() : undefined;
    if (!snap || typeof snap !== "object") return null;
    return {
      draft: String(snap.draft ?? ""),
      draftRev: Number(snap.draftRev ?? 0),
      phase: String(snap.phase ?? "plain"),
      occurrences: Array.isArray(snap.occurrences) ? snap.occurrences : [],
    };
  } catch {
    return null;
  }
}

interface HostSlotProps {
  sessionId?: string;
  useInput?: <T>(selector: (state: any) => T) => T;
  inputActions?: {
    captureInsertion: () => { start: number; end: number; draftRev: number };
    insertText: (text: string, span: { start: number; end: number; draftRev: number }) => boolean;
    setDraft: (text: string) => void;
    state?: { getSnapshot: () => any };
  };
}

let portalRoot: Root | null = null;
let portalContainer: HTMLDivElement | null = null;

function mountPortalHost(): () => void {
  if (typeof document === "undefined") return () => {};
  ensurePromptKitStyles();
  if (!portalContainer) {
    portalContainer = document.createElement("div");
    portalContainer.dataset.plugin = PLUGIN_NAME;
    document.body.appendChild(portalContainer);
    portalRoot = createRoot(portalContainer);
    portalRoot.render(<PortalHost />);
  }
  return () => {
    try {
      portalRoot?.unmount();
    } catch {
      // ignore
    }
    portalContainer?.remove();
    portalRoot = null;
    portalContainer = null;
  };
}

function useBindSession(props: HostSlotProps) {
  const sessionId = props.sessionId ?? "";
  const inputState = props.useInput
    ? props.useInput((s) => ({
        draft: String(s?.draft ?? ""),
        draftRev: Number(s?.draftRev ?? 0),
        phase: String(s?.phase ?? "plain"),
        occurrences: Array.isArray(s?.occurrences) ? s.occurrences : [],
      }))
    : null;

  const latestRef = React.useRef(inputState);
  latestRef.current = inputState;

  const [blocked, setBlocked] = useState<boolean>(() => readComposerBlock(sessionId));

  useEffect(() => {
    setBlocked(readComposerBlock(sessionId));
    if (!sessionId) return;
    try {
      const store = clientCtx?.get?.("conversation")?.blocks?.storeFor?.(sessionId);
      if (store && typeof store.subscribe === "function") {
        return store.subscribe(() => setBlocked(Boolean(store.getSnapshot?.())));
      }
    } catch (err) {
      console.warn("[prompt-kit] 订阅 ComposerBlock 失败:", err);
    }
    return undefined;
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || !props.inputActions) return;
    const actions = props.inputActions;
    return promptKitController.registerBinding({
      sessionId,
      getState: () =>
        readLiveInputState(sessionId) ??
        latestRef.current ??
        (actions.state?.getSnapshot?.() ?? {
          draft: "",
          draftRev: 0,
          phase: "plain",
          occurrences: [],
        }),
      captureInsertion: () => actions.captureInsertion(),
      insertText: (text, span) => actions.insertText(text, span),
      setDraft: (text) => actions.setDraft(text),
      nativeAppend: (text) => nativeAppendDraft(sessionId, text),
      isBlocked: () => readComposerBlock(sessionId),
      focus: () => focusComposer(sessionId),
    });
  }, [sessionId, props.inputActions]);

  return { sessionId, inputState, blocked };
}

const FROZEN_PHASES = new Set(["adjudicating", "submitting", "sending"]);

function LibraryEntryButton(props: HostSlotProps) {
  const snap = usePromptKitSnapshot();
  const { sessionId, inputState, blocked } = useBindSession(props);
  if (!sessionId) return null;
  const phase = inputState?.phase ?? "plain";
  // 只读三态或 ComposerBlock 禁用；命令模式 claimed 态仍允许打开提示词库浏览与复制
  const locked = FROZEN_PHASES.has(phase) || blocked;
  const active = snap.panel === "lib" || snap.panel === "edit";

  return (
    <button
      type="button"
      className={`pk-entry${active ? " is-active" : ""}`}
      disabled={locked}
      aria-expanded={active}
      title={locked ? "会话正忙或已锁定，编辑器只读" : "提示词库"}
      onClick={() => {
        if (active) promptKitController.close();
        else promptKitController.openLibrary(sessionId);
      }}
    >
      <Icon name="library" />
      <span className="pk-entry-label">提示词库</span>
    </button>
  );
}

function OptimizeEntryButton(props: HostSlotProps) {
  const snap = usePromptKitSnapshot();
  const { sessionId, inputState, blocked } = useBindSession(props);
  if (!sessionId) return null;
  const readonly = (inputState?.phase ?? "plain") !== "plain" || blocked;
  const empty = (inputState?.draft ?? "").trim().length === 0;
  const active = snap.panel === "opt";

  return (
    <button
      type="button"
      className={`pk-entry is-opt${active ? " is-active" : ""}`}
      disabled={readonly || empty}
      aria-expanded={active}
      title={readonly ? "会话正忙，编辑器只读" : empty ? "先输入草稿后即可优化" : "优化当前草稿"}
      onClick={() => {
        if (active) promptKitController.close();
        else promptKitController.openOptimizer(sessionId);
      }}
    >
      <Icon name="spark" />
      <span className="pk-entry-label">优化</span>
    </button>
  );
}

export function apply(ctx: any): void {
  clientCtx = ctx;
  const disposers: Array<() => void> = [];
  disposers.push(mountPortalHost());

  // 单项降级保护：单个槽位或触发器失败不影响宿主会话界面
  // 必须通过 inject(sessionId) 显式注入 sessionId（SessionStandardProps 不含该字段）
  try {
    if (ctx?.slots?.inject && ctx?.slots?.register) {
      const disposeLeft = ctx.slots.inject("conversation.input.left", () =>
        ctx.slots.register(
          {
            name: "conversation.input.left",
            id: "prompt-kit-library",
            order: 40,
            inject: (sessionId?: string) => ({ sessionId }),
          },
          LibraryEntryButton,
        ),
      );
      if (typeof disposeLeft === "function") disposers.push(disposeLeft);
    }
  } catch {
    // ignore slot failure
  }

  try {
    if (ctx?.slots?.inject && ctx?.slots?.register) {
      const disposeRight = ctx.slots.inject("conversation.input.right", () =>
        ctx.slots.register(
          {
            name: "conversation.input.right",
            id: "prompt-kit-optimize",
            order: 15,
            inject: (sessionId?: string) => ({ sessionId }),
          },
          OptimizeEntryButton,
        ),
      );
      if (typeof disposeRight === "function") disposers.push(disposeRight);
    }
  } catch {
    // ignore slot failure
  }

  // 斜杠触发源：用 ctx.inject 惰性子作用域获取 inputTriggers，绝不直接读取未注入属性避免 cordis 抛错
  const registerSlashSource = (inputTriggers: any) => {
    if (!inputTriggers || typeof inputTriggers.registerSource !== "function") return undefined;
    return inputTriggers.registerSource({
      trigger: "/",
      name: "提示词",
      order: 60,
      async candidates(_session: any, req: { query?: string }) {
        await promptKitController.ensureLoaded();
        const q = String(req?.query ?? "").trim().toLowerCase();
        return promptKitController
          .getSnapshot()
          .templates.filter(
            (t) =>
              t.enabled &&
              (!q ||
                [t.name, t.description, SCENE_LABELS[t.scene], t.body].some((s) =>
                  s.toLowerCase().includes(q),
                )),
          )
          .slice(0, 8)
          .map((t) => ({
            // InputTriggerCandidate 必填 name，分组字段为 section；不传 label 避免行尾露出内部 ID
            name: t.name,
            value: t.id,
            description: t.description,
            section: "提示词",
          }));
      },
      onPick(pick: {
        candidate?: { value?: string };
        session?: { id?: string; sessionId?: string };
        span?: { start: number; end: number; draftRev: number };
      }) {
        const id = String(pick?.candidate?.value ?? "");
        const tpl = promptKitController.getSnapshot().templates.find((t) => t.id === id);
        if (!tpl) return undefined;
        const sid = String(pick?.session?.id ?? pick?.session?.sessionId ?? "");
        if (parseVars(tpl.body).length > 0 && sid) {
          promptKitController.openLibrary(sid, {
            templateId: tpl.id,
            slashSpan: pick.span ?? null,
          });
          return "handled";
        }
        promptKitController.recordMru(tpl.id);
        return { text: tpl.body };
      },
    });
  };

  try {
    if (typeof ctx?.inject === "function") {
      // ctx.inject 返回子 Fiber（随插件卸载自动回收），无需作为 disposer 函数收集
      ctx.inject(["inputTriggers"], (ictx: any) => {
        try {
          const svc = typeof ictx?.get === "function" ? ictx.get("inputTriggers") : undefined;
          const disposeTrigger = registerSlashSource(svc);
          if (typeof disposeTrigger === "function" && typeof ictx?.effect === "function") {
            ictx.effect(() => disposeTrigger, "dsh-plugin-prompt-kit-client: slash trigger");
          } else if (typeof disposeTrigger === "function") {
            disposers.push(disposeTrigger);
          }
        } catch {
          // ignore trigger failure inside optional scope
        }
      });
    } else if (typeof ctx?.get === "function") {
      const disposeTrigger = registerSlashSource(ctx.get("inputTriggers"));
      if (typeof disposeTrigger === "function") disposers.push(disposeTrigger);
    }
  } catch {
    // ignore trigger registration failure
  }

  if (typeof ctx?.effect === "function") {
    ctx.effect(
      () => () => {
        clientCtx = null;
        for (const d of disposers.splice(0)) {
          try {
            d();
          } catch {
            // ignore
          }
        }
      },
      "dsh-plugin-prompt-kit-client: cleanup",
    );
  }
}
