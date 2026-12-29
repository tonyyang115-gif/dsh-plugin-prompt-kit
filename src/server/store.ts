import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  OPTIMIZE_MODES,
  TEMPLATE_SCENES,
  type ModelRef,
  type OptimizeMode,
  type PromptKitState,
  type PromptTemplate,
  type TemplateRevision,
  type TemplateScene,
} from "../shared/types.ts";
import { createBuiltinTemplates } from "./builtin.ts";
import { ensurePromptKitDir, type PromptKitPaths } from "./paths.ts";

export class PromptKitError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface TemplatesFile {
  version: 1;
  templates: PromptTemplate[];
}

interface HistoryFile {
  version: 1;
  /** 模板 id → 历史快照，最新在前。 */
  revisions: Record<string, TemplateRevision[]>;
}

const MAX_REVISIONS = 20;

function defaultState(): PromptKitState {
  return {
    version: 1,
    mruIds: ["builtin-proposal-review", "builtin-wechat-article", "builtin-code-review"],
    lastOptimizeMode: "structure",
    optimizeModel: null,
    presetBindings: {},
  };
}

function sanitizePresetBindings(raw: unknown, validIds: Set<string>): Record<string, string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [presetId, ids] of Object.entries(raw as Record<string, unknown>)) {
    if (!presetId || !Array.isArray(ids)) continue;
    const kept = [...new Set(ids.filter((id): id is string => typeof id === "string" && validIds.has(id)))];
    if (kept.length > 0) out[presetId] = kept;
  }
  return out;
}

function isValidScene(value: unknown): value is TemplateScene {
  return typeof value === "string" && (TEMPLATE_SCENES as readonly string[]).includes(value);
}

function isValidMode(value: unknown): value is OptimizeMode {
  return typeof value === "string" && (OPTIMIZE_MODES as readonly string[]).includes(value);
}

function isValidModelRef(value: unknown): value is ModelRef {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const ref = value as Record<string, unknown>;
  return (
    typeof ref.provider === "string" &&
    ref.provider.trim().length > 0 &&
    typeof ref.model === "string" &&
    ref.model.trim().length > 0
  );
}

function writeJsonAtomic(targetPath: string, data: unknown, dataDir: string): void {
  const tmpPath = join(dataDir, `.${randomUUID()}.tmp`);
  writeFileSync(tmpPath, JSON.stringify(data, null, 2) + "\n", "utf8");
  renameSync(tmpPath, targetPath);
}

function sanitizeImportedTemplate(raw: unknown, orderBase: number): PromptTemplate {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new PromptKitError(400, "INVALID_TEMPLATE", "每条模板必须是 JSON 对象");
  }
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  const body = typeof obj.body === "string" ? obj.body.trim() : "";
  if (!name || name.length > 36) {
    throw new PromptKitError(400, "INVALID_NAME", "模板名称必须为 1–36 字符的非空字符串");
  }
  if (!body || body.length > 20000) {
    throw new PromptKitError(400, "INVALID_BODY", "模板正文必须为非空字符串且不超过 20000 字符");
  }
  const scene: TemplateScene = isValidScene(obj.scene) ? obj.scene : "custom";
  const descriptionRaw = typeof obj.description === "string" ? obj.description.trim() : "";
  const description = descriptionRaw ? descriptionRaw.slice(0, 80) : "自定义模板";
  const icon = typeof obj.icon === "string" && obj.icon.trim() ? obj.icon.trim() : "file";
  const now = new Date().toISOString();
  const rawId = typeof obj.id === "string" ? obj.id.trim() : "";
  // 保留合法稳定 id，便于跨导出/导入幂等去重
  const id = rawId && /^[a-zA-Z0-9_-]{1,80}$/.test(rawId) ? rawId : `user-${randomUUID().slice(0, 8)}`;

  return {
    id,
    name,
    description,
    scene,
    icon,
    body,
    order: typeof obj.order === "number" && Number.isFinite(obj.order) ? obj.order : orderBase,
    enabled: obj.enabled !== false,
    starred: Boolean(obj.starred),
    source: obj.source === "builtin" ? "builtin" : "user",
    createdAt: typeof obj.createdAt === "string" && obj.createdAt ? obj.createdAt : now,
    updatedAt: now,
  };
}

/**
 * 单一真相源本地存储（~/.dsh/plugins/prompt-kit/templates.json 与 state.json）。
 */
export class PromptKitStore {
  readonly paths: PromptKitPaths;
  private templates: PromptTemplate[] = [];
  private state: PromptKitState = defaultState();
  private history: Record<string, TemplateRevision[]> = {};

  constructor(paths: PromptKitPaths) {
    this.paths = paths;
    ensurePromptKitDir(paths);
    this.load();
  }

  private load(): void {
    if (existsSync(this.paths.templatesPath)) {
      const parsed = JSON.parse(readFileSync(this.paths.templatesPath, "utf8")) as Partial<TemplatesFile>;
      if (parsed && Array.isArray(parsed.templates)) {
        this.templates = parsed.templates.filter(
          (item): item is PromptTemplate =>
            Boolean(item) &&
            typeof item.id === "string" &&
            typeof item.name === "string" &&
            typeof item.body === "string" &&
            isValidScene(item.scene),
        );
      } else {
        throw new Error(`templates.json 结构异常：${this.paths.templatesPath}`);
      }
    } else {
      this.templates = createBuiltinTemplates();
      this.persistTemplates();
    }

    if (existsSync(this.paths.statePath)) {
      const parsed = JSON.parse(readFileSync(this.paths.statePath, "utf8")) as Partial<PromptKitState>;
      const validIds = new Set(this.templates.map((t) => t.id));
      this.state = {
        version: 1,
        mruIds: Array.isArray(parsed?.mruIds)
          ? parsed.mruIds.filter((id): id is string => typeof id === "string" && validIds.has(id)).slice(0, 5)
          : defaultState().mruIds,
        lastOptimizeMode: isValidMode(parsed?.lastOptimizeMode) ? parsed.lastOptimizeMode : "structure",
        optimizeModel: isValidModelRef(parsed?.optimizeModel) ? parsed.optimizeModel : null,
        presetBindings: sanitizePresetBindings(parsed?.presetBindings, validIds),
      };
    } else {
      this.state = defaultState();
      this.persistState();
    }

    // 历史是附属状态：缺失或结构异常一律视为空历史，不阻断插件加载
    this.history = {};
    if (existsSync(this.paths.historyPath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.paths.historyPath, "utf8")) as Partial<HistoryFile>;
        const revisions = parsed?.revisions;
        if (revisions && typeof revisions === "object" && !Array.isArray(revisions)) {
          for (const [id, list] of Object.entries(revisions)) {
            if (!Array.isArray(list)) continue;
            const kept = list
              .filter(
                (item): item is TemplateRevision =>
                  Boolean(item) &&
                  typeof item.revisionId === "string" &&
                  typeof item.name === "string" &&
                  typeof item.body === "string" &&
                  isValidScene(item.scene),
              )
              .slice(0, MAX_REVISIONS);
            if (kept.length > 0) this.history[id] = kept;
          }
        }
      } catch (err) {
        console.warn(
          `[prompt-kit] 历史文件解析失败，已按空历史启动：${this.paths.historyPath}`,
          err,
        );
        this.history = {};
      }
    }
  }

  private persistHistory(next: Record<string, TemplateRevision[]> = this.history): void {
    const payload: HistoryFile = { version: 1, revisions: next };
    writeJsonAtomic(this.paths.historyPath, payload, this.paths.dataDir);
  }

  private persistTemplates(nextTemplates: PromptTemplate[] = this.templates): void {
    const payload: TemplatesFile = { version: 1, templates: nextTemplates };
    writeJsonAtomic(this.paths.templatesPath, payload, this.paths.dataDir);
  }

  private persistState(nextState: PromptKitState = this.state): void {
    writeJsonAtomic(this.paths.statePath, nextState, this.paths.dataDir);
  }

  listTemplates(): PromptTemplate[] {
    return [...this.templates].sort((a, b) => a.order - b.order);
  }

  getState(): PromptKitState {
    return {
      version: 1,
      mruIds: [...this.state.mruIds],
      lastOptimizeMode: this.state.lastOptimizeMode,
      optimizeModel: this.state.optimizeModel ? { ...this.state.optimizeModel } : null,
      presetBindings: Object.fromEntries(
        Object.entries(this.state.presetBindings).map(([presetId, ids]) => [presetId, [...ids]]),
      ),
    };
  }

  saveTemplate(input: Record<string, unknown>): PromptTemplate {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const body = typeof input.body === "string" ? input.body.trim() : "";
    if (!name || name.length > 36) {
      throw new PromptKitError(400, "INVALID_NAME", "模板名称必须为 1–36 字符");
    }
    if (!body || body.length > 20000) {
      throw new PromptKitError(400, "INVALID_BODY", "模板正文不能为空且不超过 20000 字符");
    }
    const scene: TemplateScene = isValidScene(input.scene) ? input.scene : "custom";
    const descriptionRaw = typeof input.description === "string" ? input.description.trim() : "";
    const description = descriptionRaw ? descriptionRaw.slice(0, 80) : "自定义模板";
    const icon = typeof input.icon === "string" && input.icon.trim() ? input.icon.trim() : "file";
    const now = new Date().toISOString();

    const targetId = typeof input.id === "string" ? input.id.trim() : "";
    const existingIdx = targetId ? this.templates.findIndex((t) => t.id === targetId) : -1;

    // 仅允许原地更新用户模板；内置模板编辑一律另存为新的 user 模板
    if (existingIdx >= 0 && this.templates[existingIdx].source === "user") {
      const prev = this.templates[existingIdx];
      const updated: PromptTemplate = {
        ...prev,
        name,
        description,
        scene,
        icon,
        body,
        updatedAt: now,
      };
      const nextTemplates = [...this.templates];
      nextTemplates[existingIdx] = updated;
      // 先写盘成功再更新内存，防止 IO 失败污染运行态
      this.persistTemplates(nextTemplates);
      this.templates = nextTemplates;
      const unchanged =
        prev.name === name &&
        prev.description === description &&
        prev.scene === scene &&
        prev.icon === icon &&
        prev.body === body;
      // 内容无变化不产生历史，避免重复保存堆出无意义版本
      if (!unchanged) {
        const snapshot: TemplateRevision = {
          revisionId: randomUUID(),
          name: prev.name,
          description: prev.description,
          scene: prev.scene,
          icon: prev.icon,
          body: prev.body,
          savedAt: prev.updatedAt,
        };
        const nextHistory = {
          ...this.history,
          [prev.id]: [snapshot, ...(this.history[prev.id] ?? [])].slice(0, MAX_REVISIONS),
        };
        // 历史为附属状态：写失败不影响已成功的保存
        try {
          this.persistHistory(nextHistory);
          this.history = nextHistory;
        } catch {
          // 忽略历史写盘失败
        }
      }
      return updated;
    }

    const minOrder = this.templates.reduce((min, t) => Math.min(min, t.order), 0);
    const created: PromptTemplate = {
      id: `user-${randomUUID().slice(0, 8)}`,
      name,
      description,
      scene,
      icon,
      body,
      order: minOrder - 1,
      enabled: true,
      starred: Boolean(input.starred),
      source: "user",
      createdAt: now,
      updatedAt: now,
    };
    const nextTemplates = [created, ...this.templates];
    this.persistTemplates(nextTemplates);
    this.templates = nextTemplates;
    return created;
  }

  toggleTemplate(input: Record<string, unknown>): PromptTemplate {
    const id = typeof input.id === "string" ? input.id.trim() : "";
    const idx = this.templates.findIndex((t) => t.id === id);
    if (idx < 0) {
      throw new PromptKitError(404, "NOT_FOUND", `模板不存在：${id}`);
    }
    const prev = this.templates[idx];
    const next: PromptTemplate = {
      ...prev,
      enabled: typeof input.enabled === "boolean" ? input.enabled : prev.enabled,
      starred: typeof input.starred === "boolean" ? input.starred : prev.starred,
      order: typeof input.order === "number" && Number.isFinite(input.order) ? input.order : prev.order,
      updatedAt: new Date().toISOString(),
    };
    const nextTemplates = [...this.templates];
    nextTemplates[idx] = next;
    this.persistTemplates(nextTemplates);
    this.templates = nextTemplates;
    return next;
  }

  deleteTemplate(idRaw: unknown): { deletedId: string } {
    const id = typeof idRaw === "string" ? idRaw.trim() : "";
    const idx = this.templates.findIndex((t) => t.id === id);
    if (idx < 0) {
      throw new PromptKitError(404, "NOT_FOUND", `模板不存在：${id}`);
    }
    if (this.templates[idx].source !== "user") {
      throw new PromptKitError(403, "BUILTIN_PROTECTED", "内置模板不可删除，可使用停用代替");
    }
    const nextTemplates = this.templates.filter((_, i) => i !== idx);
    const nextState: PromptKitState = {
      ...this.state,
      mruIds: this.state.mruIds.filter((item) => item !== id),
      presetBindings: sanitizePresetBindings(
        Object.fromEntries(
          Object.entries(this.state.presetBindings).map(([presetId, ids]) => [
            presetId,
            ids.filter((item) => item !== id),
          ]),
        ),
        new Set(nextTemplates.map((t) => t.id)),
      ),
    };
    // 删除模板为主操作；MRU 状态文件为可恢复附属状态，写失败不回滚已成功的删除
    this.persistTemplates(nextTemplates);
    this.templates = nextTemplates;
    try {
      this.persistState(nextState);
      this.state = nextState;
    } catch {
      // 忽略附属 MRU 写盘失败，下次读取会自动过滤不存在的模板 id
    }
    if (this.history[id]) {
      const nextHistory = { ...this.history };
      delete nextHistory[id];
      try {
        this.persistHistory(nextHistory);
        this.history = nextHistory;
      } catch {
        // 忽略附属历史写盘失败
      }
    }
    return { deletedId: id };
  }

  exportTemplates(): TemplatesFile {
    return {
      version: 1,
      templates: this.listTemplates(),
    };
  }

  importTemplates(rawPayload: unknown): {
    imported: PromptTemplate[];
    skippedCount: number;
    templates: PromptTemplate[];
  } {
    if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload)) {
      throw new PromptKitError(400, "INVALID_SCHEMA", "导入数据必须是 JSON 对象");
    }
    const obj = rawPayload as Record<string, unknown>;
    if (!Array.isArray(obj.templates) || obj.templates.length === 0) {
      throw new PromptKitError(400, "INVALID_SCHEMA", "需要包含非空的 templates 数组");
    }
    const rawList = obj.templates;
    const minOrder = this.templates.reduce((min, t) => Math.min(min, t.order), 0);
    // 全量预校验后再按 id 或内置同体（name + body）幂等去重
    const validated = rawList.map((item, i) =>
      sanitizeImportedTemplate(item, minOrder - rawList.length + i),
    );
    const existingIds = new Set(this.templates.map((t) => t.id));
    const existingBuiltinKeys = new Set(
      this.templates.filter((t) => t.source === "builtin").map((t) => `${t.name}\0${t.body}`),
    );
    const imported: PromptTemplate[] = [];
    let skippedCount = 0;

    for (const item of validated) {
      const builtinKey = `${item.name}\0${item.body}`;
      if (existingIds.has(item.id) || (item.source === "builtin" && existingBuiltinKeys.has(builtinKey))) {
        skippedCount++;
        continue;
      }
      // 防止导入同批内部重复，且不让导入数据伪造 builtin 身份
      existingIds.add(item.id);
      if (item.source === "builtin") existingBuiltinKeys.add(builtinKey);
      imported.push({ ...item, source: "user" });
    }

    if (imported.length > 0) {
      const nextTemplates = [...imported, ...this.templates];
      this.persistTemplates(nextTemplates);
      this.templates = nextTemplates;
    }
    return { imported, skippedCount, templates: this.listTemplates() };
  }

  updateState(input: Record<string, unknown>): PromptKitState {
    const next: PromptKitState = { ...this.state, mruIds: [...this.state.mruIds] };
    if (Array.isArray(input.mruIds)) {
      const validIds = new Set(this.templates.map((t) => t.id));
      next.mruIds = [...new Set(input.mruIds.filter((id): id is string => typeof id === "string" && validIds.has(id)))].slice(0, 5);
    }
    if (isValidMode(input.lastOptimizeMode)) {
      next.lastOptimizeMode = input.lastOptimizeMode;
    }
    if (input.optimizeModel === null) {
      next.optimizeModel = null;
    } else if (input.optimizeModel !== undefined) {
      if (!isValidModelRef(input.optimizeModel)) {
        throw new PromptKitError(400, "INVALID_MODEL", "optimizeModel 须为 null 或包含非空 provider 与 model");
      }
      next.optimizeModel = {
        provider: input.optimizeModel.provider.trim(),
        model: input.optimizeModel.model.trim(),
      };
    }
    if (input.presetBindings !== undefined) {
      next.presetBindings = sanitizePresetBindings(
        input.presetBindings,
        new Set(this.templates.map((t) => t.id)),
      );
    }
    this.persistState(next);
    this.state = next;
    return this.getState();
  }

  listHistory(idRaw: unknown): TemplateRevision[] {
    const id = typeof idRaw === "string" ? idRaw.trim() : "";
    if (!this.templates.some((t) => t.id === id)) {
      throw new PromptKitError(404, "NOT_FOUND", `模板不存在：${id}`);
    }
    return (this.history[id] ?? []).map((item) => ({ ...item }));
  }

  rollbackTemplate(idRaw: unknown, revisionIdRaw: unknown): PromptTemplate {
    const id = typeof idRaw === "string" ? idRaw.trim() : "";
    const revisionId = typeof revisionIdRaw === "string" ? revisionIdRaw.trim() : "";
    const target = this.templates.find((t) => t.id === id);
    if (!target || target.source !== "user") {
      throw new PromptKitError(404, "NOT_FOUND", `模板不存在：${id}`);
    }
    const revision = (this.history[id] ?? []).find((item) => item.revisionId === revisionId);
    if (!revision) {
      throw new PromptKitError(404, "REVISION_NOT_FOUND", `历史版本不存在：${revisionId || id}`);
    }
    // 走保存路径：当前内容也会进历史，回滚本身可再次撤销
    return this.saveTemplate({
      id,
      name: revision.name,
      description: revision.description,
      scene: revision.scene,
      icon: revision.icon,
      body: revision.body,
    });
  }
}
