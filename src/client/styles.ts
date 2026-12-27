const STYLE_TAG_ID = "dsh-plugin-prompt-kit-styles";

const CSS_TEXT = `
/* 宿主 --dsw-* 定义在 body 与 body[data-ds-dark-theme]，映射必须落在 body 才能正确继承 */
body {
  --pk-bg: var(--dsw-alias-bg-base, #fff);
  --pk-side: var(--dsw-specific-sidebar-fill, #f7f8fa);
  --pk-panel: var(--dsw-specific-menu, #fff);
  --pk-surface: var(--dsw-alias-bg-module-platform, #f6f8fb);
  --pk-hover: var(--dsw-alias-interactive-bg-hover, #edf0f5);
  --pk-selected: var(--dsw-alias-interactive-bg-active, #eaf1ff);
  --pk-ink: var(--dsw-alias-label-primary, #171b24);
  --pk-text: var(--dsw-alias-label-secondary, #323943);
  --pk-sub: var(--dsw-alias-label-tertiary, #606975);
  --pk-muted: var(--dsw-alias-label-caption, #7a8391);
  --pk-line: var(--dsw-alias-border-l1, #e5e8ee);
  --pk-stroke: var(--dsw-alias-border-l2, #dbe0e8);
  --pk-accent: var(--dsw-alias-state-business-primary, #3569db);
  --pk-soft: var(--dsw-alias-state-business-tertiary, #edf4ff);
  /* 固定高对比主按钮色：白字对比度浅色 5.73:1 / 深色 5.01:1（hover 浅 7.45:1 / 深 4.62:1，均满足 WCAG AA >= 4.5:1） */
  --pk-primary: #2f60cc;
  --pk-primary-hover: #244fb0;
  --pk-pop-bg: var(--dsw-alias-bg-layer-2, #ffffff);
  --pk-add: var(--dsw-alias-file-diff-added-bg, #e0f5eb);
  --pk-del: var(--dsw-alias-file-diff-deleted-bg, #fce8e7);
  --pk-warn: var(--dsw-alias-state-warn-tertiary, #fff5e4);
  --pk-toast: var(--dsw-alias-toast-bg, #171b24);
  --pk-success: #137350;
  --pk-red: #ae4241;
  --pk-amber: #925012;
  --pk-shadow-float: var(--dsw-elevation-panel, 0 0 0 1px rgba(16,34,73,.1), 0 6px 20px rgba(19,35,66,.08), 0 24px 60px -14px rgba(21,44,84,.24));
  --pk-veil: rgba(15, 23, 42, .24);
}
body[data-ds-dark-theme] {
  --pk-primary: #3569db;
  --pk-primary-hover: #3d6fe0;
  --pk-pop-bg: var(--dsw-alias-bg-layer-2, #2c2c2e);
  --pk-success: #76d9ad;
  --pk-red: #ffa29e;
  --pk-amber: #ffc67d;
  --pk-veil: rgba(0, 0, 0, .5);
}

/* 工具行紧凑入口按钮组 */
.pk-entry-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.pk-entry {
  box-sizing: border-box;
  height: 27px;
  padding: 0 8px;
  border: none;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--pk-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color .14s, color .14s;
}
.pk-entry:hover:not(:disabled) { background: var(--pk-hover); color: var(--pk-ink); }
.pk-entry:disabled { opacity: .45; cursor: not-allowed; }
.pk-entry.is-opt { color: var(--pk-accent); }
.pk-entry.is-opt:hover:not(:disabled) { background: var(--pk-soft); color: var(--pk-accent); }
.pk-entry.is-active { background: var(--pk-soft); color: var(--pk-accent); }
.pk-entry svg { width: 14px; height: 14px; flex: none; }

/* 统一 Portal 居中轻模态浮层 */
.pk-veil {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: var(--pk-veil);
  backdrop-filter: blur(2px);
}
.pk-modal {
  position: fixed;
  z-index: 1205;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(860px, calc(100vw - 28px));
  height: min(570px, calc(100dvh - 88px));
  background: var(--pk-panel);
  color: var(--pk-ink);
  border: 1px solid var(--pk-line);
  border-radius: 18px;
  box-shadow: var(--pk-shadow-float);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  line-height: 1.5;
  box-sizing: border-box;
  backdrop-filter: var(--dsw-menu-backdrop-filter, none);
}
.pk-modal *, .pk-modal *::before, .pk-modal *::after { box-sizing: border-box; }
.pk-modal svg, .pk-pop svg, .pk-subdialog svg { width: 15px; height: 15px; flex: none; display: inline-block; vertical-align: middle; }
.pk-modal button, .pk-modal input, .pk-modal textarea, .pk-modal select {
  font: inherit;
  color: inherit;
}
.pk-modal button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: none;
  background: transparent;
  border-radius: 8px;
  cursor: pointer;
  white-space: nowrap;
  padding: 0;
  transition: background-color .14s, color .14s, border-color .14s;
}
.pk-modal button:hover:not(:disabled) { background: var(--pk-hover); color: var(--pk-ink); }
.pk-modal button:disabled { opacity: .45; cursor: not-allowed; }
.pk-modal button:focus-visible, .pk-modal input:focus-visible, .pk-modal textarea:focus-visible, .pk-modal select:focus-visible {
  outline: 2px solid var(--pk-accent);
  outline-offset: 2px;
}
.pk-modal input, .pk-modal textarea, .pk-modal select {
  min-width: 0;
  width: 100%;
  background: var(--pk-bg);
  border: 1px solid var(--pk-stroke);
  border-radius: 9px;
  padding: 6px 10px;
}
.pk-modal input:focus, .pk-modal textarea:focus, .pk-modal select:focus {
  border-color: var(--pk-accent);
  box-shadow: 0 0 0 3px var(--pk-soft);
  outline: none;
}

.pk-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.pk-col { display: flex; flex-direction: column; min-width: 0; }
.pk-grow { flex: 1; min-width: 0; }
.pk-clip { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.pk-muted { color: var(--pk-muted); }
.pk-sub { color: var(--pk-sub); }
.pk-accent { color: var(--pk-accent); }
.pk-small { font-size: 12px; }
.pk-sep { width: 1px; height: 14px; background: var(--pk-stroke); flex: none; }

.pk-icon-btn { width: 28px; height: 28px; color: var(--pk-sub); flex: none; }
.pk-icon-btn svg { width: 16px; height: 16px; }
.pk-icon-btn.is-active { color: var(--pk-accent); }
.pk-btn { height: 33px; padding: 0 13px; font-size: 13px; font-weight: 500; color: var(--pk-text); }
.pk-btn svg { width: 15px; height: 15px; flex: none; }
.pk-btn.outline { border: 1px solid var(--pk-stroke); background: transparent; }
.pk-btn.primary { background: var(--pk-primary); color: #fff; padding: 0 15px; }
.pk-btn.primary:hover:not(:disabled) { background: var(--pk-primary-hover); color: #fff; }
.pk-btn.tertiary { background: var(--pk-soft); color: var(--pk-accent); }
.pk-btn.danger { color: var(--pk-red); }
.pk-btn.sm { height: 26px; padding: 0 8px; font-size: 12px; }
.pk-btn.sm svg { width: 13px; height: 13px; }

.pk-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  line-height: 19px;
  padding: 0 6px;
  border-radius: 6px;
  background: var(--pk-surface);
  color: var(--pk-sub);
  border: 1px solid var(--pk-line);
  white-space: nowrap;
}
.pk-badge.accent { background: var(--pk-soft); color: var(--pk-accent); border-color: transparent; }
.pk-badge.warn { background: var(--pk-warn); color: var(--pk-amber); border-color: transparent; }

/* 头部 Tabs */
.pk-head {
  height: 52px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 14px 0 20px;
  border-bottom: 1px solid var(--pk-line);
}
.pk-tab {
  height: 100%;
  margin-right: 10px;
  border-radius: 0 !important;
  position: relative;
  font-size: 14px;
  font-weight: 550;
  color: var(--pk-sub);
}
.pk-tab svg { width: 16px; height: 16px; }
.pk-tab.is-active { color: var(--pk-accent); }
.pk-tab.is-active::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2.5px;
  border-radius: 2px;
  background: var(--pk-accent);
}
.pk-tab:hover:not(:disabled) { background: transparent !important; color: var(--pk-accent) !important; }

.pk-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }

/* 03 提示词库 */
.pk-lib { flex: 1; min-height: 0; display: grid; grid-template-columns: clamp(250px, 34%, 300px) minmax(0, 1fr); }
.pk-browse {
  background: var(--pk-surface);
  border-right: 1px solid var(--pk-line);
  display: flex;
  flex-direction: column;
  padding: 12px 10px 0;
  min-height: 0;
}
.pk-search {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  padding: 0 9px;
  margin: 0 2px;
  border: 1px solid var(--pk-stroke);
  border-radius: 9px;
  background: var(--pk-bg);
  color: var(--pk-muted);
}
.pk-search svg { width: 15px; height: 15px; flex: none; }
.pk-search input { border: none !important; box-shadow: none !important; padding: 0 !important; background: transparent !important; font-size: 13px; }
.pk-mru { margin: 9px 2px 2px; display: flex; flex-direction: column; gap: 5px; }
.pk-mru-title { font-size: 11px; color: var(--pk-muted); display: flex; align-items: center; gap: 4px; }
.pk-mru-title svg { width: 12px; height: 12px; }
.pk-mru-list { display: flex; flex-wrap: wrap; gap: 5px; }
.pk-mru-chip {
  height: 24px !important;
  padding: 0 8px !important;
  font-size: 11.5px;
  color: var(--pk-text);
  border: 1px solid var(--pk-line) !important;
  background: var(--pk-bg) !important;
  border-radius: 6px !important;
  max-width: 100%;
}
.pk-mru-chip:hover:not(:disabled) { background: var(--pk-soft) !important; color: var(--pk-accent) !important; }
.pk-filters { display: flex; align-items: center; gap: 4px; margin: 8px 2px 6px; }
.pk-items { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; padding-bottom: 10px; }
.pk-tpl-item {
  width: 100%;
  justify-content: flex-start !important;
  text-align: left;
  padding: 9px !important;
  min-height: 54px;
  border-radius: 10px !important;
  gap: 10px !important;
}
.pk-tpl-item.is-active { background: var(--pk-selected) !important; color: var(--pk-accent) !important; }
.pk-tpl-icon {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  flex: none;
  background: var(--pk-soft);
  color: var(--pk-accent);
}
.pk-tpl-icon svg { width: 16px; height: 16px; }
.pk-tpl-name { font-size: 13px; font-weight: 550; line-height: 19px; color: var(--pk-ink); }
.pk-tpl-item.is-active .pk-tpl-name { color: var(--pk-accent); }
.pk-tpl-desc { font-size: 11.5px; color: var(--pk-sub); line-height: 17px; }
.pk-kbd-bar {
  border-top: 1px solid var(--pk-line);
  padding: 6px 8px;
  font-size: 11px;
  color: var(--pk-muted);
  display: flex;
  justify-content: space-between;
  flex: none;
}
.pk-kbd-bar kbd {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid var(--pk-stroke);
  background: var(--pk-bg);
  color: var(--pk-sub);
}

.pk-detail { min-height: 0; display: flex; flex-direction: column; background: var(--pk-bg); }
.pk-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 22px 14px; }
.pk-detail h2 { margin: 0; font-size: 17.5px; font-weight: 600; line-height: 25px; }
.pk-summary { margin: 4px 0 14px; font-size: 12.5px; color: var(--pk-sub); }
.pk-label { font-size: 12px; font-weight: 500; color: var(--pk-sub); display: flex; align-items: center; gap: 6px; }
.pk-preview {
  margin: 6px 0 14px;
  padding: 11px 14px;
  border-radius: 10px;
  border: 1px solid var(--pk-line);
  background: var(--pk-surface);
  font-size: 13.5px;
  line-height: 1.78;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.pk-slot {
  display: inline-block;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--pk-soft);
  color: var(--pk-accent);
}
.pk-slot.is-empty { background: var(--pk-warn); color: var(--pk-amber); }
.pk-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 11px; }
.pk-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; font-weight: 500; color: var(--pk-text); }
.pk-field.wide { grid-column: 1 / -1; }
.pk-field input, .pk-field select { height: 35px; font-size: 13px; font-weight: 400; }
.pk-field textarea { min-height: 120px; resize: vertical; line-height: 1.7; font-size: 13px; font-weight: 400; }
.pk-hint { margin-top: 10px; font-size: 11.5px; color: var(--pk-amber); display: flex; align-items: center; gap: 5px; }
.pk-syntax-box {
  font-size: 11.5px;
  line-height: 1.65;
  color: var(--pk-sub);
  background: var(--pk-surface);
  border: 1px solid var(--pk-line);
  border-radius: 8px;
  padding: 8px 11px;
}
.pk-syntax-box code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  color: var(--pk-accent);
  background: var(--pk-soft);
  padding: 1px 4px;
  border-radius: 4px;
}

.pk-foot {
  min-height: 58px;
  padding: 11px 20px;
  border-top: 1px solid var(--pk-line);
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  background: var(--pk-panel);
}
.pk-split { display: inline-flex; }
.pk-split .pk-btn.primary:first-child { border-radius: 8px 0 0 8px; padding: 0 13px; }
.pk-split .pk-btn.primary:last-child { width: 30px; padding: 0; border-left: 1px solid rgba(255,255,255,.3); border-radius: 0 8px 8px 0; }

/* 04 优化草稿 */
.pk-opt-body { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 11px; padding: 14px 20px 12px; overflow: auto; }
.pk-modes { display: flex; flex-wrap: wrap; gap: 6px; }
.pk-mode-btn {
  height: 30px;
  padding: 0 11px !important;
  font-size: 12.5px;
  color: var(--pk-sub);
  border: 1px solid var(--pk-line) !important;
  border-radius: 8px !important;
}
.pk-mode-btn.is-active { background: var(--pk-soft) !important; border-color: var(--pk-accent) !important; color: var(--pk-accent) !important; font-weight: 550; }
.pk-compare {
  display: grid;
  grid-template-columns: 1fr 1fr;
  flex: 1;
  min-height: 165px;
  border: 1px solid var(--pk-line);
  border-radius: 11px;
  overflow: hidden;
}
.pk-pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--pk-bg); }
.pk-pane.is-source { background: var(--pk-surface); border-right: 1px solid var(--pk-line); }
.pk-pane-head { display: flex; align-items: center; gap: 6px; padding: 9px 13px 6px; font-size: 12.5px; font-weight: 550; color: var(--pk-text); white-space: nowrap; flex-wrap: nowrap; flex: none; }
.pk-pane-head > :not(.pk-grow) { flex-shrink: 0; white-space: nowrap; }
.pk-pane-head .pk-row { flex-shrink: 0; white-space: nowrap; }
.pk-pane-body { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 13px 13px; font-size: 13.5px; line-height: 1.72; white-space: pre-wrap; overflow-wrap: anywhere; }
.pk-ins { background: var(--pk-add); color: var(--pk-success); border-radius: 3px; text-decoration: none; }
.pk-del { background: var(--pk-del); color: var(--pk-red); border-radius: 3px; text-decoration: line-through; }
.pk-switch { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--pk-sub); padding: 2px 4px !important; }
.pk-track { width: 26px; height: 15px; border-radius: 20px; background: var(--pk-stroke); position: relative; display: inline-block; }
.pk-track::after { content: ""; position: absolute; left: 2px; top: 2px; width: 11px; height: 11px; border-radius: 50%; background: #fff; transition: transform .15s; }
.pk-switch[aria-checked="true"] .pk-track { background: var(--pk-primary); }
.pk-switch[aria-checked="true"] .pk-track::after { transform: translateX(11px); }
.pk-refine { display: flex; align-items: center; gap: 8px; padding: 7px 9px; border-radius: 10px; background: var(--pk-surface); border: 1px solid var(--pk-line); }
.pk-refine input { height: 30px; font-size: 12.5px; background: var(--pk-bg); }
.pk-note { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 8px; background: var(--pk-warn); color: var(--pk-amber); font-size: 12px; }
.pk-note svg { width: 14px; height: 14px; flex: none; }

/* Portal 到 body 的下拉菜单：不透明底色 + 独立按钮样式重置（不依赖 .pk-modal 祖先） */
.pk-pop {
  position: fixed;
  z-index: 1220;
  min-width: 170px;
  max-height: 300px;
  overflow-y: auto;
  padding: 5px;
  border-radius: 12px;
  background: var(--pk-pop-bg);
  color: var(--pk-ink);
  border: 1px solid var(--pk-line);
  box-shadow: var(--pk-shadow-float);
  display: flex;
  flex-direction: column;
  gap: 2px;
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 13px;
  line-height: 1.5;
}
.pk-pop *, .pk-pop *::before, .pk-pop *::after { box-sizing: border-box; }
.pk-pop button {
  appearance: none;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 12.5px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  padding: 0 10px;
  color: var(--pk-ink);
  border-radius: 8px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color .14s, color .14s;
}
.pk-pop button:hover:not(:disabled) { background: var(--pk-hover); color: var(--pk-ink); }
.pk-pop button:disabled { opacity: .45; cursor: not-allowed; }
.pk-pop button:focus-visible { outline: 2px solid var(--pk-accent); outline-offset: 1px; }
.pk-pop button.is-active { background: var(--pk-soft); color: var(--pk-accent); }
.pk-pop button svg { width: 14px; height: 14px; flex: none; }

/* 撤销/状态 Toast（默认兜底 120px，运行时动态锚定输入框卡片正上方 12px） */
.pk-toast {
  position: fixed;
  z-index: 1240;
  left: 50%;
  bottom: 120px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--pk-toast);
  color: #fff;
  border-radius: 12px;
  padding: 8px 10px 8px 14px;
  box-shadow: var(--pk-shadow-float);
  font-size: 13px;
  max-width: 92vw;
}
.pk-toast button {
  border: none;
  border-radius: 6px;
  background: rgba(255,255,255,.16);
  color: #fff;
  padding: 4px 9px;
  font-size: 12.5px;
  cursor: pointer;
}
.pk-toast button:hover { background: rgba(255,255,255,.26); }

/* 内部确认/JSON 对话框 */
.pk-subdialog-veil { position: fixed; inset: 0; z-index: 1230; background: var(--pk-veil); }
.pk-subdialog {
  position: fixed;
  z-index: 1235;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(440px, calc(100vw - 32px));
  background: var(--pk-pop-bg);
  color: var(--pk-ink);
  border: 1px solid var(--pk-line);
  border-radius: 16px;
  box-shadow: var(--pk-shadow-float);
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  line-height: 1.5;
}
.pk-subdialog *, .pk-subdialog *::before, .pk-subdialog *::after { box-sizing: border-box; }
.pk-subdialog button {
  appearance: none;
  border: none;
  background: transparent;
  font: inherit;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 8px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color .14s, color .14s;
}
.pk-subdialog button:hover:not(:disabled) { background: var(--pk-hover); color: var(--pk-ink); }
.pk-subdialog button:focus-visible, .pk-subdialog textarea:focus-visible { outline: 2px solid var(--pk-accent); outline-offset: 2px; }
.pk-subdialog .pk-btn.outline { border: 1px solid var(--pk-stroke); background: var(--pk-bg); color: var(--pk-ink); }
.pk-subdialog .pk-btn.primary { background: var(--pk-primary); color: #fff; padding: 0 15px; }
.pk-subdialog .pk-btn.primary:hover:not(:disabled) { background: var(--pk-primary-hover); color: #fff; }
.pk-subdialog h3 { margin: 0; font-size: 15.5px; font-weight: 600; }
.pk-subdialog p { margin: 0; font-size: 12.5px; color: var(--pk-sub); line-height: 1.6; }
.pk-subdialog textarea {
  width: 100%;
  background: var(--pk-bg);
  color: var(--pk-ink);
  border: 1px solid var(--pk-stroke);
  border-radius: 9px;
  padding: 8px 10px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  min-height: 160px;
  resize: vertical;
}
.pk-err { font-size: 12px; color: var(--pk-red); }

@keyframes pk-spin { to { transform: rotate(360deg); } }
.pk-spin { animation: pk-spin 1s linear infinite; display: inline-flex; }
.pk-back-mobile { display: none !important; }

@media (max-width: 610px) {
  .pk-entry .pk-entry-label { display: none; }
  .pk-lib { display: flex; }
  .pk-browse { width: 100%; border-right: none; }
  .pk-lib.has-detail .pk-browse { display: none; }
  .pk-lib:not(.has-detail) .pk-detail { display: none; }
  .pk-detail { flex: 1; }
  .pk-back-mobile { display: inline-flex !important; }
  .pk-compare { display: flex; flex-direction: column; flex: 0 0 auto; }
  .pk-pane.is-source { border-right: none; border-bottom: 1px solid var(--pk-line); }
  .pk-fields { grid-template-columns: 1fr; }
}
`;

export function ensurePromptKitStyles(): void {
  if (typeof document === "undefined") return;
  if (document.querySelector(`style[data-plugin-css="${STYLE_TAG_ID}"]`)) return;
  const tag = document.createElement("style");
  tag.dataset.plugin = "dsh-plugin-prompt-kit";
  tag.dataset.pluginCss = STYLE_TAG_ID;
  tag.textContent = CSS_TEXT;
  document.head.appendChild(tag);
}
