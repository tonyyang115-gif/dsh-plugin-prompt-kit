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

function defaultState(): PromptKitState {
  return {
    version: 1,
    mruIds: ["builtin-proposal-review", "builtin-wechat-article", "builtin-code-review"],
    lastOptimizeMode: "structure",
    optimizeModel: null,
  };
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
      };
    } else {
      this.state = defaultState();
      this.persistState();
    }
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
      const updated: PromptTemplate = {
        ...this.templates[existingIdx],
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
    this.persistState(next);
    this.state = next;
    return this.getState();
  }
}
