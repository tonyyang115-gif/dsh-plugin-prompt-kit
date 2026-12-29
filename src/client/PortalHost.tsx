import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { promptKitApi } from "./api.ts";
import { promptKitController, type ControllerSnapshot } from "./controller.ts";
import { copyText, Icon } from "./icons.tsx";
import { OptimizePanel } from "./OptimizePanel.tsx";
import { TemplateEditor, TemplatePanel } from "./TemplatePanel.tsx";

export function usePromptKitSnapshot(): ControllerSnapshot {
  const [snap, setSnap] = useState<ControllerSnapshot>(() => promptKitController.getSnapshot());
  useEffect(() => promptKitController.subscribe(() => setSnap(promptKitController.getSnapshot())), []);
  return snap;
}

interface ToastAnchor {
  left: number | string;
  bottom: number;
}

/**
 * 动态计算 Toast 锚点：贴合当前可见输入框卡片正上方 12px，水平居中于卡片，
 * 自动适配 Hero、贴底普通会话、多行草稿与附件栏高度。
 */
function computeToastAnchor(): ToastAnchor {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return { left: "50%", bottom: 120 };
  }
  const seedEl =
    document.querySelector<HTMLElement>(".pk-entry") ??
    document.querySelector<HTMLElement>('[data-lexical-editor="true"]');
  const cardEl =
    seedEl?.closest<HTMLElement>("[class*='_card']") ??
    seedEl?.closest<HTMLElement>("[data-composer-seat]") ??
    document.querySelector<HTMLElement>("[data-composer-seat]");
  if (!cardEl) {
    return { left: "50%", bottom: 120 };
  }
  const rect = cardEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return { left: "50%", bottom: 120 };
  }
  const left = Math.round(Math.max(16, Math.min(window.innerWidth - 16, rect.left + rect.width / 2)));
  const bottom = Math.round(Math.max(16, Math.min(window.innerHeight - 64, window.innerHeight - rect.top + 12)));
  return { left, bottom };
}

export function PortalHost() {
  const snap = usePromptKitSnapshot();
  const modalRef = useRef<HTMLElement | null>(null);
  const confirmRef = useRef<HTMLDivElement | null>(null);
  const jsonDlgRef = useRef<HTMLDivElement | null>(null);
  const historyRef = useRef<HTMLDivElement | null>(null);
  const [jsonKind, setJsonKind] = useState<"export" | "import" | null>(null);
  const [rollingBack, setRollingBack] = useState<string | null>(null);
  const [jsonText, setJsonText] = useState("");
  const [jsonErr, setJsonErr] = useState("");
  const [toastAnchor, setToastAnchor] = useState<ToastAnchor>({ left: "50%", bottom: 120 });

  useEffect(() => {
    if (!snap.toast) return;
    const updateAnchor = () => setToastAnchor(computeToastAnchor());
    updateAnchor();
    window.addEventListener("resize", updateAnchor);
    return () => window.removeEventListener("resize", updateAnchor);
  }, [snap.toast?.seq]);

  useEffect(() => {
    const activeContainer = snap.confirmDialog
      ? confirmRef.current
      : snap.history
        ? historyRef.current
        : jsonKind
          ? jsonDlgRef.current
          : snap.panel !== "closed"
            ? modalRef.current
            : null;
    if (!activeContainer) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        // 按最上层弹窗优先关闭
        if (snap.confirmDialog) {
          promptKitController.closeConfirm();
        } else if (snap.history) {
          promptKitController.closeHistory();
        } else if (jsonKind) {
          setJsonKind(null);
        } else if (snap.panel === "edit" && snap.activeSessionId) {
          promptKitController.openLibrary(snap.activeSessionId);
        } else {
          promptKitController.close();
        }
        return;
      }
      if (e.key === "Tab") {
        const focusables = Array.from(
          activeContainer.querySelectorAll<HTMLElement>(
            "button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled)",
          ),
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !activeContainer.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !activeContainer.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [snap.panel, snap.activeSessionId, snap.confirmDialog, snap.history, jsonKind]);

  const openJsonDialog = async (kind: "export" | "import") => {
    setJsonErr("");
    setJsonKind(kind);
    if (kind === "export") {
      try {
        const data = await promptKitApi.exportTemplates();
        setJsonText(JSON.stringify(data, null, 2));
      } catch (err) {
        setJsonErr(err instanceof Error ? err.message : String(err));
      }
    } else {
      setJsonText("");
    }
  };

  const applyImport = async () => {
    setJsonErr("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      setJsonErr("JSON 格式错误，请检查引号与逗号");
      return;
    }
    try {
      const res = await promptKitApi.importTemplates(parsed);
      promptKitController.setTemplates(res.templates);
      setJsonKind(null);
      promptKitController.showNotice(
        res.skippedCount > 0
          ? `已导入 ${res.importedCount} 条模板，跳过 ${res.skippedCount} 条重复项`
          : `已校验并导入 ${res.importedCount} 条模板`,
      );
    } catch (err) {
      setJsonErr(err instanceof Error ? err.message : String(err));
    }
  };

  if (typeof document === "undefined") return null;

  const binding = promptKitController.getBinding(snap.activeSessionId);
  const canOpenOpt = Boolean(binding && binding.getState().draft.trim().length > 0 && binding.getState().phase === "plain");

  return createPortal(
    <>
      {snap.panel !== "closed" && (
        <>
          <div className="pk-veil" onClick={() => promptKitController.close()} />
          <section
            ref={modalRef}
            className="pk-modal"
            role="dialog"
            aria-modal="true"
            aria-label="提示词助手"
          >
            <header className="pk-head">
              {snap.panel === "edit" ? (
                <>
                  <button
                    type="button"
                    className="pk-btn"
                    onClick={() => {
                      if (snap.activeSessionId) promptKitController.openLibrary(snap.activeSessionId);
                    }}
                  >
                    <Icon name="left" />
                    <span>返回提示词库</span>
                  </button>
                  <strong>{snap.editingTemplate?.source === "user" ? "编辑模板" : "新建模板"}</strong>
                  <span className="pk-grow" />
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={`pk-tab${snap.panel === "lib" ? " is-active" : ""}`}
                    onClick={() => {
                      if (snap.activeSessionId && snap.panel !== "lib") {
                        promptKitController.openLibrary(snap.activeSessionId);
                      }
                    }}
                  >
                    <Icon name="library" />
                    <span>提示词库</span>
                  </button>
                  <button
                    type="button"
                    className={`pk-tab${snap.panel === "opt" ? " is-active" : ""}`}
                    disabled={!canOpenOpt || Boolean(snap.slashSpan)}
                    onClick={() => {
                      if (snap.activeSessionId && snap.panel !== "opt") {
                        promptKitController.openOptimizer(snap.activeSessionId);
                      }
                    }}
                  >
                    <Icon name="spark" />
                    <span>优化草稿</span>
                  </button>
                  <span className="pk-grow" />
                  {snap.panel === "lib" && (
                    <button
                      type="button"
                      className="pk-btn"
                      onClick={() => promptKitController.openEditor(null)}
                    >
                      <Icon name="plus" />
                      <span>新建模板</span>
                    </button>
                  )}
                </>
              )}
              <span className="pk-sep" />
              <button
                type="button"
                className="pk-icon-btn"
                aria-label="关闭面板"
                title="关闭面板 · Esc"
                onClick={() => promptKitController.close()}
              >
                <Icon name="close" />
              </button>
            </header>

            {snap.panel === "lib" && (
              <TemplatePanel
                snap={snap}
                controller={promptKitController}
                onOpenJson={(k) => void openJsonDialog(k)}
              />
            )}
            {snap.panel === "edit" && (
              <TemplateEditor initial={snap.editingTemplate} controller={promptKitController} />
            )}
            {snap.panel === "opt" && <OptimizePanel snap={snap} controller={promptKitController} />}
          </section>
        </>
      )}

      {jsonKind && (
        <>
          <div className="pk-subdialog-veil" onClick={() => setJsonKind(null)} />
          <div ref={jsonDlgRef} className="pk-subdialog" role="dialog" aria-modal="true">
            <h3>{jsonKind === "export" ? "导出模板库（JSON）" : "导入模板库（JSON）"}</h3>
            <p>
              {jsonKind === "export"
                ? "对应单一真相源 ~/.dsh/plugins/prompt-kit/templates.json。"
                : "将执行 schema 校验；非法 JSON 或缺失必填字段会被拒绝且不污染现有库。"}
            </p>
            <textarea
              value={jsonText}
              readOnly={jsonKind === "export"}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder='{"version":1,"templates":[{"name":"示例","scene":"custom","body":"你好 {{对象:读者}}"}]}'
            />
            {jsonErr && <div className="pk-err">{jsonErr}</div>}
            <div className="pk-row">
              {jsonKind === "export" && (
                <button
                  type="button"
                  className="pk-btn"
                  onClick={async () => {
                    const ok = await copyText(jsonText);
                    promptKitController.showNotice(ok ? "已复制 JSON" : "复制失败");
                  }}
                >
                  <Icon name="copy" />
                  <span>复制</span>
                </button>
              )}
              <span className="pk-grow" />
              <button type="button" className="pk-btn outline" onClick={() => setJsonKind(null)}>
                关闭
              </button>
              {jsonKind === "import" && (
                <button type="button" className="pk-btn primary" onClick={() => void applyImport()}>
                  校验并导入
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {snap.confirmDialog && (
        <>
          <div className="pk-subdialog-veil" onClick={() => promptKitController.closeConfirm()} />
          <div ref={confirmRef} className="pk-subdialog" role="dialog" aria-modal="true">
            <h3>{snap.confirmDialog.title}</h3>
            <p>{snap.confirmDialog.detail}</p>
            <div className="pk-row">
              <span className="pk-grow" />
              <button type="button" className="pk-btn outline" onClick={() => promptKitController.closeConfirm()}>
                取消
              </button>
              <button
                type="button"
                className="pk-btn primary"
                onClick={() => {
                  const run = snap.confirmDialog?.onConfirm;
                  promptKitController.closeConfirm();
                  run?.();
                }}
              >
                {snap.confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </>
      )}

      {snap.history && (
        <>
          <div className="pk-subdialog-veil" onClick={() => promptKitController.closeHistory()} />
          <div ref={historyRef} className="pk-subdialog" role="dialog" aria-modal="true" aria-label="版本历史">
            <h3>版本历史</h3>
            <p>回滚会把当前内容也存入历史，因此可以再次撤销。</p>
            {snap.history.revisions.length === 0 ? (
              <p className="pk-sub">该模板还没有历史版本</p>
            ) : (
              <div className="pk-scroll" style={{ maxHeight: 320 }}>
                {snap.history.revisions.map((rev) => (
                  <div
                    key={rev.revisionId}
                    className="pk-col"
                    style={{ gap: 4, padding: "8px 0", borderTop: "1px solid var(--pk-line)" }}
                  >
                    <div className="pk-row">
                      <strong className="pk-clip">{rev.name}</strong>
                      <span className="pk-small pk-sub">{new Date(rev.savedAt).toLocaleString()}</span>
                      <span className="pk-grow" />
                      <button
                        type="button"
                        className="pk-btn sm"
                        disabled={rollingBack !== null}
                        onClick={() => {
                          setRollingBack(rev.revisionId);
                          void promptKitController
                            .rollbackTemplate(rev.revisionId)
                            .finally(() => setRollingBack(null));
                        }}
                      >
                        <Icon name="redo" />
                        <span>{rollingBack === rev.revisionId ? "回滚中…" : "回滚"}</span>
                      </button>
                    </div>
                    <pre
                      className="pk-small"
                      style={{
                        margin: 0,
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                        maxHeight: 96,
                        overflowY: "auto",
                      }}
                    >
                      {rev.body}
                    </pre>
                  </div>
                ))}
              </div>
            )}
            <div className="pk-row">
              <span className="pk-grow" />
              <button
                type="button"
                className="pk-btn outline"
                onClick={() => promptKitController.closeHistory()}
              >
                关闭
              </button>
            </div>
          </div>
        </>
      )}

      {snap.toast && (
        <div
          className="pk-toast"
          role="status"
          style={{ left: toastAnchor.left, bottom: toastAnchor.bottom }}
        >
          <span>{snap.toast.message}</span>
          {snap.toast.canUndo && (
            <button type="button" onClick={() => promptKitController.performUndo()}>
              撤销
            </button>
          )}
          {snap.toast.copyText !== undefined && (
            <button
              type="button"
              onClick={async () => {
                const ok = await copyText(snap.toast!.copyText!);
                promptKitController.showNotice(ok ? "已复制原稿" : "复制失败，请手动复制");
              }}
            >
              {snap.toast.copyLabel ?? "复制原稿"}
            </button>
          )}
          <button type="button" aria-label="关闭提示" onClick={() => promptKitController.dismissNotice()}>
            ×
          </button>
        </div>
      )}
    </>,
    document.body,
  );
}
