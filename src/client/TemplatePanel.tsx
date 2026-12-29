import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  SCENE_LABELS,
  TEMPLATE_SCENES,
  type PromptTemplate,
  type TemplateScene,
} from "../shared/types.ts";
import { findEmptyVars, parseVars, parseVarToken, renderTemplateText, VAR_PATTERN } from "../shared/vars.ts";
import { promptKitApi } from "./api.ts";
import type { ControllerSnapshot, PromptKitController } from "./controller.ts";
import { copyText, Icon } from "./icons.tsx";

type FilterValue = "all" | TemplateScene | "disabled";

function renderHighlightedPreview(body: string, values: Record<string, string>): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let last = 0;
  let idx = 0;
  for (const match of body.matchAll(VAR_PATTERN)) {
    const start = match.index ?? 0;
    if (start > last) {
      nodes.push(body.slice(last, start));
    }
    const info = parseVarToken(match[1]);
    const val = values[info.key]?.trim() ?? "";
    nodes.push(
      <span key={`v-${idx++}`} className={`pk-slot${val ? "" : " is-empty"}`}>
        {val || `{{${info.key}}}`}
      </span>,
    );
    last = start + match[0].length;
  }
  if (last < body.length) nodes.push(body.slice(last));
  return nodes;
}

export function TemplatePanel({
  snap,
  controller,
  onOpenJson,
}: {
  snap: ControllerSnapshot;
  controller: PromptKitController;
  onOpenJson: (kind: "export" | "import") => void;
}) {
  const [query, setQuery] = useState("");
  const [sceneFilter, setSceneFilter] = useState<FilterValue>("all");
  const [favOnly, setFavOnly] = useState(false);
  const [mobileDetail, setMobileDetail] = useState(Boolean(snap.selectedTemplateId));
  const [valuesById, setValuesById] = useState<Record<string, Record<string, string>>>({});
  const [sceneMenuOpen, setSceneMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [insertMenuOpen, setInsertMenuOpen] = useState(false);
  const [popPos, setPopPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const firstVarRef = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const binding = controller.getBinding(snap.activeSessionId);
  const inputState = binding?.getState();
  const hasOccurrences = (inputState?.occurrences?.length ?? 0) > 0;
  const isReadonly = (inputState?.phase ?? "plain") !== "plain" || Boolean(binding?.isBlocked?.());
  const hasDraft = (inputState?.draft?.trim().length ?? 0) > 0;

  const presetBindings = snap.state.presetBindings;
  const presetPinnedIds = useMemo(() => {
    const presetId = snap.presetId;
    return presetId ? (presetBindings[presetId] ?? []) : [];
  }, [snap.presetId, presetBindings]);
  const currentPresetName = snap.presetId
    ? (snap.presets.find((p) => p.id === snap.presetId)?.name ?? snap.presetId)
    : "";

  const filteredTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = snap.templates.filter((t) => {
      if (sceneFilter === "disabled") {
        if (t.enabled) return false;
      } else {
        if (!t.enabled) return false;
        if (sceneFilter !== "all" && t.scene !== sceneFilter) return false;
      }
      if (favOnly && !t.starred) return false;
      if (!q) return true;
      return [t.name, t.description, SCENE_LABELS[t.scene], t.body].some((field) =>
        field.toLowerCase().includes(q),
      );
    });
    if (presetPinnedIds.length === 0) return list;
    // 当前 agentPreset 绑定的模板按绑定顺序置顶，其余保持原有顺序
    const rank = new Map(presetPinnedIds.map((id, index) => [id, index]));
    const pos = (id: string) => rank.get(id) ?? Number.MAX_SAFE_INTEGER;
    return [...list].sort((a, b) => pos(a.id) - pos(b.id));
  }, [snap.templates, query, sceneFilter, favOnly, presetPinnedIds]);

  const activeTemplate = useMemo(() => {
    const found = filteredTemplates.find((t) => t.id === snap.selectedTemplateId);
    return found ?? filteredTemplates[0] ?? null;
  }, [filteredTemplates, snap.selectedTemplateId]);

  const mruItems = useMemo(() => {
    return snap.state.mruIds
      .map((id) => snap.templates.find((t) => t.id === id && t.enabled))
      .filter((t): t is PromptTemplate => Boolean(t))
      .slice(0, 3);
  }, [snap.state.mruIds, snap.templates]);

  const parsedVars = useMemo(
    () => (activeTemplate ? parseVars(activeTemplate.body) : []),
    [activeTemplate],
  );

  const activeValues = useMemo(() => {
    if (!activeTemplate) return {};
    const stored = valuesById[activeTemplate.id] ?? {};
    const merged: Record<string, string> = {};
    for (const v of parsedVars) {
      merged[v.key] = v.key in stored ? stored[v.key] : v.defaultValue;
    }
    return merged;
  }, [activeTemplate, parsedVars, valuesById]);

  const emptyVarKeys = useMemo(
    () => (activeTemplate ? findEmptyVars(activeTemplate.body, activeValues) : []),
    [activeTemplate, activeValues],
  );

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  const openMenuAt = (
    el: HTMLElement,
    setter: (open: boolean) => void,
    align: "left" | "right" = "left",
    estimatedHeight = 200,
  ) => {
    const rect = el.getBoundingClientRect();
    setSceneMenuOpen(false);
    setMoreMenuOpen(false);
    setInsertMenuOpen(false);
    const openDown = rect.bottom + estimatedHeight + 12 <= window.innerHeight;
    const top = openDown
      ? rect.bottom + 6
      : Math.max(8, rect.top - estimatedHeight - 6);
    setPopPos({
      left: Math.max(8, Math.min(window.innerWidth - 196, align === "left" ? rect.left : rect.right - 188)),
      top,
    });
    setter(true);
  };

  const applyTemplate = (mode?: "fill" | "append" | "insert" | "replace" | "span", tpl?: PromptTemplate) => {
    const t = tpl ?? activeTemplate;
    if (!t || !t.enabled || !snap.activeSessionId) return;
    const live = binding?.getState();
    const expectedDraftRev = live?.draftRev;
    const text =
      tpl && parseVars(tpl.body).length === 0 ? tpl.body : renderTemplateText(t.body, activeValues);
    const resolvedMode = mode ?? (snap.slashSpan ? "span" : hasDraft ? "append" : "fill");

    // 非空草稿整段替换前走统一二级确认弹窗（支持最上层 Esc 与 Tab 焦点锁定）
    if (resolvedMode === "replace" && (live?.draft?.trim().length ?? 0) > 0 && expectedDraftRev !== undefined) {
      const sid = snap.activeSessionId;
      controller.openConfirm({
        title: "替换整个草稿？",
        detail: `现有文字将被「${t.name}」替换；若当前草稿包含引用块也会一并清除，替换后可通过底部撤销条恢复文本。`,
        confirmLabel: "替换草稿",
        onConfirm: () => {
          const res = controller.applyWrite({
            sessionId: sid,
            text,
            mode: "replace",
            expectedDraftRev,
            templateId: t.id,
          });
          if (!res.ok && res.error) controller.showNotice(res.error);
        },
      });
      return;
    }

    const result = controller.applyWrite({
      sessionId: snap.activeSessionId,
      text,
      mode: resolvedMode,
      span: snap.slashSpan,
      expectedDraftRev,
      requireEmpty: resolvedMode === "fill",
      templateId: t.id,
    });
    if (!result.ok && result.error) {
      controller.showNotice(result.error);
    }
  };

  const handleToggle = async (tpl: PromptTemplate, patch: { enabled?: boolean; starred?: boolean }) => {
    try {
      const res = await promptKitApi.toggleTemplate({ id: tpl.id, ...patch });
      controller.setTemplates(res.templates);
      if (patch.enabled === false) controller.showNotice("已停用，可在「已停用」筛选中恢复");
      if (patch.enabled === true) controller.showNotice("已启用模板");
    } catch (err) {
      controller.showNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (tpl: PromptTemplate) => {
    if (tpl.source !== "user") return;
    try {
      const res = await promptKitApi.deleteTemplate(tpl.id);
      controller.setTemplates(res.templates, res.templates.find((x) => x.enabled)?.id ?? null);
      controller.setState(res.state);
      controller.showNotice("已删除模板");
    } catch (err) {
      controller.showNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || filteredTemplates.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const idx = filteredTemplates.findIndex((t) => t.id === activeTemplate?.id);
      const nextIdx = (idx + (e.key === "ArrowDown" ? 1 : -1) + filteredTemplates.length) % filteredTemplates.length;
      controller.selectTemplate(filteredTemplates[nextIdx].id);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.metaKey || e.ctrlKey) {
        applyTemplate();
        return;
      }
      if (parsedVars.length > 0) {
        setMobileDetail(true);
        firstVarRef.current?.focus();
      } else {
        applyTemplate();
      }
    }
  };

  const primaryLabel = snap.slashSpan ? "替换指令" : hasDraft ? "追加到末尾" : "填入草稿";

  if (snap.loading && !snap.loaded) {
    return (
      <div className="pk-body" style={{ alignItems: "center", justifyContent: "center", color: "var(--pk-sub)" }}>
        正在加载模板库…
      </div>
    );
  }
  if (snap.loadError && !snap.loaded) {
    return (
      <div className="pk-body" style={{ alignItems: "center", justifyContent: "center", gap: 10 }}>
        <span className="pk-err">加载失败：{snap.loadError}</span>
        <button type="button" className="pk-btn tertiary" onClick={() => void controller.ensureLoaded(true)}>
          重试
        </button>
      </div>
    );
  }

  return (
    <div className={`pk-lib${mobileDetail && activeTemplate ? " has-detail" : ""}`}>
      <div className="pk-browse">
        <label className="pk-search">
          <Icon name="search" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="搜索模板或关键词"
            aria-label="搜索模板"
          />
        </label>

        {mruItems.length > 0 && (
          <div className="pk-mru">
            <div className="pk-mru-title">
              <Icon name="clock" />
              <span>最近使用</span>
              <span className="pk-grow" />
              <span>… 含变量</span>
            </div>
            <div className="pk-mru-list">
              {mruItems.map((tpl) => {
                const hasVar = parseVars(tpl.body).length > 0;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    className="pk-mru-chip"
                    title={hasVar ? "含变量，点击定位并填写" : "无变量，点击直接写入"}
                    onClick={() => {
                      if (hasVar) {
                        controller.selectTemplate(tpl.id);
                        setMobileDetail(true);
                        setTimeout(() => firstVarRef.current?.focus(), 0);
                      } else {
                        applyTemplate(undefined, tpl);
                      }
                    }}
                  >
                    <span className="pk-clip">{tpl.name}</span>
                    {hasVar && <span className="pk-accent">…</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="pk-filters">
          <button
            type="button"
            className="pk-btn sm"
            onClick={(e) => openMenuAt(e.currentTarget, setSceneMenuOpen, "left", 280)}
          >
            <span>
              {sceneFilter === "all" ? "全部场景" : sceneFilter === "disabled" ? "已停用" : SCENE_LABELS[sceneFilter]}
            </span>
            <Icon name="down" />
          </button>
          <span className="pk-grow" />
          <button
            type="button"
            className={`pk-btn sm${favOnly ? " tertiary" : ""}`}
            aria-pressed={favOnly}
            onClick={() => setFavOnly((prev) => !prev)}
          >
            <Icon name="star" filled={favOnly} />
            <span>收藏</span>
          </button>
        </div>

        <div className="pk-items" role="listbox" aria-label="模板列表">
          {filteredTemplates.length === 0 ? (
            <div className="pk-col" style={{ margin: "auto", alignItems: "center", gap: 8, padding: "24px 0" }}>
              <span className="pk-sub pk-small">没有匹配的模板</span>
              <button
                type="button"
                className="pk-btn sm tertiary"
                onClick={() => {
                  setQuery("");
                  setSceneFilter("all");
                  setFavOnly(false);
                }}
              >
                查看全部
              </button>
            </div>
          ) : (
            filteredTemplates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className={`pk-tpl-item${tpl.id === activeTemplate?.id ? " is-active" : ""}`}
                onClick={() => {
                  controller.selectTemplate(tpl.id);
                  setMobileDetail(true);
                }}
              >
                <span className="pk-tpl-icon">
                  <Icon name={tpl.icon} />
                </span>
                <span className="pk-col pk-grow">
                  <span className="pk-tpl-name pk-clip">{tpl.name}</span>
                  <span className="pk-tpl-desc pk-clip">{tpl.enabled ? tpl.description : "已停用"}</span>
                </span>
                {presetPinnedIds.includes(tpl.id) && (
                  <span className="pk-accent" title="当前预设置顶">
                    <Icon name="bot" />
                  </span>
                )}
                {tpl.starred && <span className="pk-accent"><Icon name="star" filled /></span>}
              </button>
            ))
          )}
        </div>

        <div className="pk-kbd-bar">
          <span><kbd>↑</kbd> <kbd>↓</kbd> 切换</span>
          <span><kbd>Enter</kbd> 选定 / ⌘Enter 填入</span>
        </div>
      </div>

      <section className="pk-detail">
        {!activeTemplate ? (
          <div className="pk-col" style={{ margin: "auto", alignItems: "center", gap: 8, color: "var(--pk-sub)" }}>
            <Icon name="book" />
            <span className="pk-small">选择模板后在此预览</span>
          </div>
        ) : (
          <>
            <div className="pk-scroll">
              <button
                type="button"
                className="pk-btn sm pk-back-mobile"
                style={{ marginBottom: 8 }}
                onClick={() => setMobileDetail(false)}
              >
                <Icon name="left" />
                <span>全部模板</span>
              </button>
              <div className="pk-row">
                <h2 className="pk-clip">{activeTemplate.name}</h2>
                <span className="pk-badge">{SCENE_LABELS[activeTemplate.scene]}</span>
                <span className="pk-grow" />
                <button
                  type="button"
                  className={`pk-icon-btn${activeTemplate.starred ? " is-active" : ""}`}
                  title={activeTemplate.starred ? "取消收藏" : "收藏模板"}
                  onClick={() => void handleToggle(activeTemplate, { starred: !activeTemplate.starred })}
                >
                  <Icon name="star" filled={activeTemplate.starred} />
                </button>
                <button
                  type="button"
                  className="pk-icon-btn"
                  title={activeTemplate.source === "user" ? "编辑模板" : "另存为我的模板"}
                  onClick={() => controller.openEditor(activeTemplate)}
                >
                  <Icon name="edit" />
                </button>
                <button
                  type="button"
                  className="pk-icon-btn"
                  title="模板操作"
                  onClick={(e) => openMenuAt(e.currentTarget, setMoreMenuOpen, "right", 180)}
                >
                  <Icon name="more" />
                </button>
              </div>
              <p className="pk-summary">{activeTemplate.description}</p>

              <div className="pk-label">
                <span>正文预览</span>
                <span className="pk-grow" />
                <span className="pk-muted">{renderTemplateText(activeTemplate.body, activeValues).length} 字</span>
              </div>
              <div className="pk-preview">{renderHighlightedPreview(activeTemplate.body, activeValues)}</div>

              {parsedVars.length > 0 && (
                <div className="pk-fields">
                  {parsedVars.map((v, i) => (
                    <label
                      key={v.key}
                      className={`pk-field${parsedVars.length % 2 === 1 && i === 0 ? " wide" : ""}`}
                    >
                      <span className="pk-row" style={{ gap: 5 }}>
                        <span>{v.key}</span>
                        {v.type === "select" && <span className="pk-badge">下拉</span>}
                        {v.type === "date" && <span className="pk-badge">日期</span>}
                      </span>
                      {v.type === "select" && v.options ? (
                        <select
                          ref={i === 0 ? (el) => { firstVarRef.current = el; } : undefined}
                          value={activeValues[v.key] ?? v.defaultValue}
                          onChange={(e) =>
                            setValuesById((prev) => ({
                              ...prev,
                              [activeTemplate.id]: { ...activeValues, [v.key]: e.target.value },
                            }))
                          }
                        >
                          {v.options.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          ref={i === 0 ? (el) => { firstVarRef.current = el; } : undefined}
                          type={v.type === "date" ? "date" : "text"}
                          value={activeValues[v.key] ?? ""}
                          placeholder={`{{${v.key}}}`}
                          onChange={(e) =>
                            setValuesById((prev) => ({
                              ...prev,
                              [activeTemplate.id]: { ...activeValues, [v.key]: e.target.value },
                            }))
                          }
                        />
                      )}
                    </label>
                  ))}
                </div>
              )}

              {emptyVarKeys.length > 0 && (
                <div className="pk-hint">
                  <Icon name="info" />
                  <span>还有 {emptyVarKeys.length} 个未填变量，写入时将保留占位符原样。</span>
                </div>
              )}
            </div>

            <div className="pk-foot">
              <div className="pk-row pk-sub pk-small pk-grow">
                <span>{parsedVars.length > 0 ? `${parsedVars.length} 个变量` : "纯文本模板"}</span>
                {hasOccurrences && <span className="pk-badge warn">已保护 @引用</span>}
              </div>
              {activeTemplate.enabled ? (
                <>
                  <button
                    type="button"
                    className="pk-btn"
                    onClick={async () => {
                      const ok = await copyText(renderTemplateText(activeTemplate.body, activeValues));
                      controller.showNotice(ok ? "已复制到剪贴板" : "复制失败，请手动复制");
                    }}
                  >
                    <Icon name="copy" />
                    <span>复制</span>
                  </button>
                  <div className="pk-split">
                    <button
                      type="button"
                      className="pk-btn primary"
                      disabled={isReadonly}
                      onClick={(e) => applyTemplate(e.shiftKey && !snap.slashSpan ? "replace" : undefined)}
                    >
                      {primaryLabel}
                    </button>
                    <button
                      type="button"
                      className="pk-btn primary"
                      disabled={isReadonly}
                      aria-label="更多填入方式"
                      onClick={(e) => openMenuAt(e.currentTarget, setInsertMenuOpen, "right", 116)}
                    >
                      <Icon name="down" />
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  className="pk-btn primary"
                  onClick={() => void handleToggle(activeTemplate, { enabled: true })}
                >
                  启用模板
                </button>
              )}
            </div>
          </>
        )}
      </section>

      {sceneMenuOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="pk-pop"
            style={{ left: popPos.left, top: popPos.top }}
            onMouseLeave={() => setSceneMenuOpen(false)}
          >
            {(["all", ...TEMPLATE_SCENES, "disabled"] as FilterValue[]).map((val) => {
              const label = val === "all" ? "全部场景" : val === "disabled" ? "已停用" : SCENE_LABELS[val];
              return (
                <button
                  key={val}
                  type="button"
                  className={sceneFilter === val ? "is-active" : ""}
                  onClick={() => {
                    setSceneFilter(val);
                    setFavOnly(false);
                    setSceneMenuOpen(false);
                  }}
                >
                  <span className="pk-grow">{label}</span>
                  {sceneFilter === val && <Icon name="check" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}

      {moreMenuOpen &&
        activeTemplate &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="pk-pop"
            style={{ left: popPos.left, top: popPos.top }}
            onMouseLeave={() => setMoreMenuOpen(false)}
          >
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                controller.openEditor({ ...activeTemplate, source: "builtin" });
              }}
            >
              <Icon name="copy" />
              <span>复制为我的模板</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                void handleToggle(activeTemplate, { enabled: !activeTemplate.enabled });
              }}
            >
              <Icon name="history" />
              <span>{activeTemplate.enabled ? "停用模板" : "启用模板"}</span>
            </button>
            {activeTemplate.source === "user" && (
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void controller.openHistory(activeTemplate.id);
                }}
              >
                <Icon name="clock" />
                <span>版本历史</span>
              </button>
            )}
            {snap.presetId && (
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void controller.togglePresetBinding(activeTemplate.id);
                }}
              >
                <Icon name="bot" />
                <span>
                  {controller.isPresetBound(activeTemplate.id)
                    ? `从「${currentPresetName}」移除`
                    : `置顶到「${currentPresetName}」`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                onOpenJson("export");
              }}
            >
              <Icon name="download" />
              <span>导出 JSON</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                onOpenJson("import");
              }}
            >
              <Icon name="upload" />
              <span>导入 JSON</span>
            </button>
            {activeTemplate.source === "user" && (
              <button
                type="button"
                style={{ color: "var(--pk-red)" }}
                onClick={() => {
                  setMoreMenuOpen(false);
                  void handleDelete(activeTemplate);
                }}
              >
                <Icon name="trash" />
                <span>删除模板</span>
              </button>
            )}
          </div>,
          document.body,
        )}

      {insertMenuOpen &&
        activeTemplate &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="pk-pop"
            style={{ left: popPos.left, top: popPos.top }}
            onMouseLeave={() => setInsertMenuOpen(false)}
          >
            <button
              type="button"
              disabled={Boolean(snap.slashSpan)}
              onClick={() => {
                setInsertMenuOpen(false);
                applyTemplate("append");
              }}
            >
              <Icon name="plus" />
              <span>追加到末尾</span>
            </button>
            <button
              type="button"
              disabled={Boolean(snap.slashSpan) || hasOccurrences}
              onClick={() => {
                setInsertMenuOpen(false);
                applyTemplate("insert");
              }}
            >
              <Icon name="edit" />
              <span>插入光标处 / 替换选区</span>
            </button>
            <button
              type="button"
              disabled={hasOccurrences}
              onClick={() => {
                setInsertMenuOpen(false);
                applyTemplate("replace");
              }}
            >
              <Icon name="file" />
              <span>替换整个草稿</span>
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}

export function TemplateEditor({
  initial,
  controller,
}: {
  initial: PromptTemplate | null;
  controller: PromptKitController;
}) {
  const isUserEdit = initial?.source === "user";
  const [name, setName] = useState(
    initial ? (isUserEdit ? initial.name : `${initial.name} · 副本`) : "",
  );
  const [scene, setScene] = useState<TemplateScene>(initial?.scene ?? "custom");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [saving, setSaving] = useState(false);

  const detected = useMemo(() => parseVars(body), [body]);

  const handleSave = async () => {
    if (!name.trim() || !body.trim() || saving) return;
    setSaving(true);
    try {
      const res = await promptKitApi.saveTemplate({
        ...(isUserEdit && initial ? { id: initial.id } : {}),
        name: name.trim(),
        scene,
        description: description.trim() || "自定义模板",
        icon: initial?.icon ?? "file",
        body: body.trim(),
      });
      controller.setTemplates(res.templates, res.template.id);
      if (controller.getSnapshot().activeSessionId) {
        controller.openLibrary(controller.getSnapshot().activeSessionId!, {
          templateId: res.template.id,
        });
      }
      controller.showNotice("模板已保存");
    } catch (err) {
      controller.showNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pk-body">
      <div className="pk-scroll pk-col" style={{ gap: 12 }}>
        <div className="pk-fields">
          <label className="pk-field">
            <span>模板名称</span>
            <input
              value={name}
              maxLength={36}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：产品需求分析"
            />
          </label>
          <label className="pk-field">
            <span>场景</span>
            <select value={scene} onChange={(e) => setScene(e.target.value as TemplateScene)}>
              {TEMPLATE_SCENES.map((sc) => (
                <option key={sc} value={sc}>{SCENE_LABELS[sc]}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="pk-field">
          <span>简介</span>
          <input
            value={description}
            maxLength={80}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="简述模板用途（列表唯一说明）"
          />
        </label>
        <label className="pk-field">
          <span>提示词正文</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="例如：请为 {{目标用户:新任主管}} 写一份 {{风格:自然|严谨}} 风格的简报，日期 {{日期:date}}。"
          />
        </label>
        <div className="pk-syntax-box">
          内联变量语法：<code>{"{{变量}}"}</code> 文本 · <code>{"{{变量:默认值}}"}</code> 默认值 ·{" "}
          <code>{"{{风格:选项1|选项2}}"}</code> 下拉 · <code>{"{{日期:date}}"}</code> 日期
        </div>
        <div className="pk-row" style={{ flexWrap: "wrap", gap: 6 }}>
          {detected.length === 0 ? (
            <span className="pk-small pk-sub">未识别到变量，将作为纯文本模板保存</span>
          ) : (
            detected.map((v) => {
              const desc =
                v.type === "select"
                  ? `下拉(${v.options?.length ?? 0})`
                  : v.type === "date"
                    ? "日期"
                    : v.defaultValue
                      ? `默认: ${v.defaultValue}`
                      : "文本";
              return (
                <span key={v.key} className="pk-badge accent">
                  {v.key} · {desc}
                </span>
              );
            })
          )}
        </div>
      </div>
      <div className="pk-foot">
        <span className="pk-small pk-sub pk-grow">保存至本地 ~/.dsh/plugins/prompt-kit/templates.json</span>
        <button
          type="button"
          className="pk-btn"
          onClick={() => {
            const sid = controller.getSnapshot().activeSessionId;
            if (sid) controller.openLibrary(sid);
          }}
        >
          取消
        </button>
        <button
          type="button"
          className="pk-btn primary"
          disabled={!name.trim() || !body.trim() || saving}
          onClick={() => void handleSave()}
        >
          {saving ? "保存中…" : "保存模板"}
        </button>
      </div>
    </div>
  );
}
