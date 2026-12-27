import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  OPTIMIZE_MODE_LABELS,
  OPTIMIZE_MODES,
  type ModelRef,
  type OptimizeMode,
} from "../shared/types.ts";
import { promptKitApi } from "./api.ts";
import type { ControllerSnapshot, PromptKitController } from "./controller.ts";
import { computeWordDiff, defaultDiffForMode } from "./diff.ts";
import { copyText, Icon } from "./icons.tsx";

type RunStatus = "idle" | "running" | "ready" | "cancelled" | "error";

export function OptimizePanel({
  snap,
  controller,
}: {
  snap: ControllerSnapshot;
  controller: PromptKitController;
}) {
  const binding = controller.getBinding(snap.activeSessionId);
  const initialDraftState = binding?.getState() ?? {
    draft: "",
    draftRev: 0,
    phase: "plain",
    occurrences: [],
  };

  const [mode, setMode] = useState<OptimizeMode>(snap.state.lastOptimizeMode);
  const [showDiff, setShowDiff] = useState<boolean>(defaultDiffForMode(snap.state.lastOptimizeMode));
  const [customInstruction, setCustomInstruction] = useState("");
  const [refineText, setRefineText] = useState("");
  const [sourceDraft, setSourceDraft] = useState(initialDraftState.draft);
  const [sourceRev, setSourceRev] = useState(initialDraftState.draftRev);
  const [output, setOutput] = useState("");
  const [status, setStatus] = useState<RunStatus>("idle");
  const [round, setRound] = useState(1);
  const [metaModel, setMetaModel] = useState<string>("");
  const [isReasoningFiltered, setIsReasoningFiltered] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);
  const outBodyRef = useRef<HTMLDivElement | null>(null);

  const liveState = binding?.getState() ?? initialDraftState;
  const draftChanged = liveState.draftRev !== sourceRev;
  const hasOccurrences = liveState.occurrences.length > 0;
  const isReadonly = liveState.phase !== "plain" || Boolean(binding?.isBlocked?.());

  const stopStream = useCallback(() => {
    runIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => () => stopStream(), [stopStream]);

  const runOptimize = useCallback(
    async (opts?: {
      nextMode?: OptimizeMode;
      prevOutput?: string;
      feedback?: string;
      nextRound?: number;
      instruction?: string;
      modelOverride?: ModelRef | null;
    }) => {
      if (!snap.activeSessionId || !binding) return;
      const cur = binding.getState();
      if (!cur.draft.trim() || cur.phase !== "plain") return;

      const targetMode = opts?.nextMode ?? mode;
      if (targetMode === "custom" && !(opts?.instruction ?? customInstruction).trim() && !opts?.feedback) {
        stopStream();
        setStatus("idle");
        setOutput("");
        setErrorMsg("");
        return;
      }

      stopStream();
      const myRunId = runIdRef.current;
      const ac = new AbortController();
      abortRef.current = ac;

      const modelOverride =
        opts && "modelOverride" in opts ? opts.modelOverride ?? null : snap.state.optimizeModel;

      setSourceDraft(cur.draft);
      setSourceRev(cur.draftRev);
      setOutput("");
      setErrorMsg("");
      setTruncated(false);
      setStatus("running");
      setRound(opts?.nextRound ?? 1);

      let finished = false;
      let hasText = false;
      try {
        await promptKitApi.streamOptimize(
          {
            sessionId: snap.activeSessionId,
            draft: cur.draft,
            draftRev: cur.draftRev,
            mode: targetMode,
            customInstruction: targetMode === "custom" ? (opts?.instruction ?? customInstruction) : undefined,
            prevOutput: opts?.prevOutput,
            feedback: opts?.feedback,
            round: opts?.nextRound ?? 1,
            modelOverride,
          },
          ac.signal,
          (event) => {
            if (runIdRef.current !== myRunId || ac.signal.aborted) return;
            if (event.type === "meta") {
              setMetaModel(`${event.provider}/${event.model}`);
              setIsReasoningFiltered(event.isReasoningFiltered);
              setRound(event.round);
            } else if (event.type === "delta") {
              hasText = hasText || event.text.length > 0;
              setOutput((prev) => prev + event.text);
              if (outBodyRef.current) {
                outBodyRef.current.scrollTop = outBodyRef.current.scrollHeight;
              }
            } else if (event.type === "done") {
              finished = true;
              setTruncated(event.truncated);
              if (event.finishReason === "aborted") {
                setStatus("cancelled");
              } else if (event.finishReason === "error") {
                setErrorMsg(event.error ?? "优化失败");
                setStatus("error");
              } else if (!hasText) {
                setErrorMsg("模型未返回有效文本");
                setStatus("error");
              } else {
                setStatus("ready");
              }
            }
          },
        );
        if (runIdRef.current !== myRunId) return;
        if (!finished && !ac.signal.aborted) {
          setErrorMsg("响应提前结束，未收到完成信号");
          setStatus("error");
        }
      } catch (err) {
        if (runIdRef.current !== myRunId) return;
        if (ac.signal.aborted) {
          setStatus("cancelled");
        } else {
          setErrorMsg(err instanceof Error ? err.message : String(err));
          setStatus("error");
        }
      } finally {
        if (abortRef.current === ac) abortRef.current = null;
      }
    },
    [binding, customInstruction, mode, snap.activeSessionId, snap.state.optimizeModel, stopStream],
  );

  // 等待持久化偏好加载完成后再启动首轮优化，避免默认模型/模式竞态
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current || !snap.loaded) return;
    startedRef.current = true;
    const savedMode = snap.state.lastOptimizeMode;
    setMode(savedMode);
    setShowDiff(defaultDiffForMode(savedMode));
    if (savedMode !== "custom" && initialDraftState.draft.trim()) {
      void runOptimize({ nextMode: savedMode, modelOverride: snap.state.optimizeModel });
    }
  }, [initialDraftState.draft, runOptimize, snap.loaded, snap.state.lastOptimizeMode, snap.state.optimizeModel]);

  const diffResult = useMemo(
    () => computeWordDiff(sourceDraft, output, status === "ready" && showDiff),
    [sourceDraft, output, status, showDiff],
  );

  const selectedModelLabel = useMemo(() => {
    const saved = snap.state.optimizeModel;
    if (!saved) return "跟随会话";
    const found = snap.models.find((m) => m.provider === saved.provider && m.model === saved.model);
    return found ? found.label : `${saved.model}`;
  }, [snap.state.optimizeModel, snap.models]);

  const notes: string[] = [];
  if (draftChanged) notes.push("原始草稿已修改，请重新生成或仅复制当前结果。");
  if (hasOccurrences) notes.push("草稿包含 @ 引用 chip，仅支持追加或复制，避免误清引用。");
  if (mode === "system") notes.push("填入后仍为用户草稿，不会修改当前助手的系统指令。");
  if (isReasoningFiltered) notes.push("已过滤 reasoning-delta 思考链，仅流式输出正文；润色任务建议改用快速模型。");
  if (truncated) notes.push("输出达到 maxTokens 上限，可能不完整，已禁用直接写回，请复制或重试。");
  if (diffResult.disabledBySize) notes.push("文本超过 3600 字，已自动关闭词级高亮。");
  if (errorMsg) notes.push(errorMsg);

  const canWriteOutput = status === "ready" && output.trim().length > 0 && !truncated && !draftChanged && !isReadonly;

  const commitWrite = (writeMode: "append" | "replace") => {
    if (!snap.activeSessionId || !canWriteOutput) return;
    const res = controller.applyWrite({
      sessionId: snap.activeSessionId,
      text: output,
      mode: writeMode,
      expectedDraftRev: sourceRev,
      isOptimizeReplace: writeMode === "replace",
    });
    if (!res.ok && res.error) {
      controller.showNotice(res.error);
    }
  };

  const applyResult = (writeMode: "append" | "replace") => {
    if (!canWriteOutput) return;
    if (writeMode === "replace") {
      controller.openConfirm({
        title: "替换当前草稿？",
        detail: "当前草稿正文将被优化结果替换；若草稿包含引用块也会一并清除，替换后可通过底部撤销条或「恢复上一版」还原文本。",
        confirmLabel: "确认替换",
        onConfirm: () => commitWrite("replace"),
      });
      return;
    }
    commitWrite("append");
  };

  return (
    <div className="pk-body">
      <div className="pk-opt-body">
        <div className="pk-row" style={{ flexWrap: "wrap" }}>
          <div className="pk-modes pk-grow">
            {OPTIMIZE_MODES.map((m) => (
              <button
                key={m}
                type="button"
                className={`pk-mode-btn${mode === m ? " is-active" : ""}`}
                onClick={() => {
                  setMode(m);
                  setShowDiff(defaultDiffForMode(m));
                  controller.setLastOptimizeMode(m);
                  if (m === "custom") {
                    stopStream();
                    setStatus("idle");
                    setOutput("");
                    setErrorMsg("");
                  } else {
                    void runOptimize({ nextMode: m, nextRound: 1 });
                  }
                }}
              >
                {OPTIMIZE_MODE_LABELS[m]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="pk-btn sm outline"
            title="选择优化模型"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setMenuPos({
                left: Math.max(8, Math.min(window.innerWidth - 230, rect.right - 220)),
                top: rect.bottom + 6,
              });
              setModelMenuOpen((open) => !open);
            }}
          >
            <Icon name="bot" />
            <span className="pk-clip" style={{ maxWidth: 140 }}>{selectedModelLabel}</span>
            <Icon name="down" />
          </button>
        </div>

        {mode === "custom" && (
          <div className="pk-row">
            <input
              value={customInstruction}
              onChange={(e) => setCustomInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && customInstruction.trim()) {
                  void runOptimize({ nextMode: "custom", instruction: customInstruction });
                }
              }}
              placeholder="输入自定义改写要求，例如：保留原意并缩短一半"
            />
            <button
              type="button"
              className="pk-btn primary"
              disabled={!customInstruction.trim() || isReadonly}
              onClick={() => void runOptimize({ nextMode: "custom", instruction: customInstruction })}
            >
              生成
            </button>
          </div>
        )}

        <div className="pk-compare">
          <section className="pk-pane is-source">
            <div className="pk-pane-head">
              <span>原始草稿</span>
              <span className="pk-muted pk-small">{sourceDraft.length} 字</span>
            </div>
            <div className="pk-pane-body">
              {diffResult.left.map((seg, idx) =>
                seg.kind === "del" ? (
                  <del key={idx} className="pk-del">{seg.text}</del>
                ) : (
                  <React.Fragment key={idx}>{seg.text}</React.Fragment>
                ),
              )}
            </div>
          </section>

          <section className="pk-pane">
            <div className="pk-pane-head">
              <span className="pk-row pk-accent" style={{ gap: 4 }}>
                <Icon name="spark" />
                <span>优化后</span>
              </span>
              {output.length > 0 && <span className="pk-muted pk-small">{output.length} 字</span>}
              {round > 1 && <span className="pk-badge accent">第 {round} 轮</span>}
              <span className="pk-grow" />
              <button
                type="button"
                className="pk-switch"
                role="switch"
                aria-checked={showDiff && !diffResult.disabledBySize}
                disabled={status !== "ready" || diffResult.disabledBySize}
                onClick={() => setShowDiff((v) => !v)}
              >
                <span className="pk-track" />
                <span>标出改动</span>
              </button>
            </div>
            <div className="pk-pane-body" ref={outBodyRef}>
              {output.length === 0 ? (
                <span className="pk-muted">
                  {status === "running"
                    ? "正在等待模型输出…"
                    : status === "cancelled"
                      ? "已停止生成，原始草稿保持不变。"
                      : status === "error"
                        ? "生成失败，请检查模型配置后重试。"
                        : "填写改写要求后点击生成。"}
                </span>
              ) : (
                diffResult.right.map((seg, idx) =>
                  seg.kind === "add" ? (
                    <ins key={idx} className="pk-ins">{seg.text}</ins>
                  ) : (
                    <React.Fragment key={idx}>{seg.text}</React.Fragment>
                  ),
                )
              )}
            </div>
          </section>
        </div>

        {status === "ready" && !truncated && !draftChanged && !isReadonly && (
          <div className="pk-refine">
            <input
              value={refineText}
              onChange={(e) => setRefineText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && refineText.trim()) {
                  const fb = refineText;
                  setRefineText("");
                  void runOptimize({ prevOutput: output, feedback: fb, nextRound: round + 1 });
                }
              }}
              placeholder="基于当前结果继续微调，例如：再简短一半 / 改成分点列表"
            />
            <button
              type="button"
              className="pk-btn sm tertiary"
              disabled={!refineText.trim()}
              onClick={() => {
                const fb = refineText;
                setRefineText("");
                void runOptimize({ prevOutput: output, feedback: fb, nextRound: round + 1 });
              }}
            >
              <Icon name="send" />
              <span>微调</span>
            </button>
          </div>
        )}

        {notes.length > 0 && (
          <div className="pk-note" role="status">
            <Icon name="info" />
            <span>{notes.join(" ")}</span>
          </div>
        )}

        <div className="pk-row pk-small pk-sub">
          <Icon name="bot" />
          <span>{metaModel || selectedModelLabel}</span>
          <span className="pk-grow" />
          {status === "running" && (
            <span className="pk-row" style={{ gap: 5 }}>
              <span className="pk-spin"><Icon name="loader" /></span>
              <span>正在生成…</span>
            </span>
          )}
          {status === "ready" && !truncated && (
            <span className="pk-row" style={{ color: "var(--pk-success)", gap: 4 }}>
              <Icon name="check" />
              <span>已完成</span>
            </span>
          )}
          {status === "ready" && truncated && (
            <span className="pk-row" style={{ color: "var(--pk-amber)", gap: 4 }}>
              <Icon name="info" />
              <span>输出不完整</span>
            </span>
          )}
          {status === "cancelled" && <span>已停止</span>}
          {status === "error" && <span style={{ color: "var(--pk-red)" }}>出错</span>}
        </div>
      </div>

      <div className="pk-foot">
        <button
          type="button"
          className="pk-btn"
          disabled={isReadonly && status !== "running"}
          onClick={() => {
            if (status === "running") {
              stopStream();
              setStatus("cancelled");
            } else {
              void runOptimize({ nextRound: 1 });
            }
          }}
        >
          <Icon name={status === "running" ? "stop" : "redo"} filled={status === "running"} />
          <span>{status === "running" ? "停止" : "重新生成"}</span>
        </button>

        {snap.lastOptBackup?.sessionId === snap.activeSessionId && (
          <button
            type="button"
            className="pk-btn sm"
            onClick={() => controller.restoreLastOptBackup(snap.activeSessionId!)}
          >
            <Icon name="history" />
            <span>恢复上一版</span>
          </button>
        )}

        <span className="pk-grow" />
        <button
          type="button"
          className="pk-btn"
          disabled={status !== "ready" || !output}
          onClick={async () => {
            const ok = await copyText(output);
            controller.showNotice(ok ? "已复制到剪贴板" : "复制失败，请手动复制");
          }}
        >
          <Icon name="copy" />
          <span>复制</span>
        </button>
        <button
          type="button"
          className="pk-btn outline"
          disabled={!canWriteOutput}
          onClick={() => applyResult("append")}
        >
          追加到末尾
        </button>
        <button
          type="button"
          className="pk-btn primary"
          disabled={!canWriteOutput || hasOccurrences}
          onClick={() => applyResult("replace")}
        >
          替换草稿
        </button>
      </div>

      {modelMenuOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="pk-pop"
            style={{ left: menuPos.left, top: menuPos.top, width: 228 }}
            onMouseLeave={() => setModelMenuOpen(false)}
          >
            <button
              type="button"
              className={snap.state.optimizeModel === null ? "is-active" : ""}
              onClick={() => {
                controller.setOptimizeModel(null);
                setModelMenuOpen(false);
                if (mode !== "custom") {
                  void runOptimize({ nextRound: 1, modelOverride: null });
                } else {
                  stopStream();
                  setStatus("idle");
                  setOutput("");
                }
              }}
            >
              <span className="pk-grow">跟随当前会话</span>
              {snap.state.optimizeModel === null && <Icon name="check" />}
            </button>
            {snap.models.map((m) => {
              const active =
                snap.state.optimizeModel?.provider === m.provider &&
                snap.state.optimizeModel?.model === m.model;
              const nextModel: ModelRef = { provider: m.provider, model: m.model };
              return (
                <button
                  key={`${m.provider}:${m.model}`}
                  type="button"
                  className={active ? "is-active" : ""}
                  onClick={() => {
                    controller.setOptimizeModel(nextModel);
                    setModelMenuOpen(false);
                    if (mode !== "custom") {
                      void runOptimize({ nextRound: 1, modelOverride: nextModel });
                    } else {
                      stopStream();
                      setStatus("idle");
                      setOutput("");
                    }
                  }}
                >
                  <span className="pk-grow pk-clip">{m.label}</span>
                  {m.isReasoning && <span className="pk-badge warn">思考</span>}
                  {active && <Icon name="check" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
