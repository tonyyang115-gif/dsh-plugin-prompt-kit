import { API_BASE, OPTIMIZE_MODES, PLUGIN_NAME, type OptimizeMode, type OptimizeRequest, type PresetInfo } from "../shared/types.ts";
import { createOptimizeStream, listAvailableModels } from "./optimizer.ts";
import { PromptKitError, type PromptKitStore } from "./store.ts";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new PromptKitError(400, "INVALID_JSON", "请求体必须是 JSON 对象");
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof PromptKitError) throw err;
    throw new PromptKitError(400, "INVALID_JSON", "请求体不是合法的 JSON");
  }
}

function handleError(err: unknown): Response {
  if (err instanceof PromptKitError) {
    return jsonResponse({ ok: false, code: err.code, error: err.message }, err.status);
  }
  const message = err instanceof Error ? err.message : String(err);
  return jsonResponse({ ok: false, code: "INTERNAL_ERROR", error: message }, 500);
}

function parseOptimizeRequest(body: Record<string, unknown>): OptimizeRequest {
  const draft = typeof body.draft === "string" ? body.draft : "";
  if (!draft.trim()) {
    throw new PromptKitError(400, "EMPTY_DRAFT", "待优化草稿不能为空");
  }
  const mode =
    typeof body.mode === "string" && (OPTIMIZE_MODES as readonly string[]).includes(body.mode)
      ? (body.mode as OptimizeMode)
      : "polish";
  // 严格区分三态：undefined（用已保存偏好）、null（强制跟随当前会话）、ModelRef（使用指定模型）；畸形值直接报 400
  let modelOverride: OptimizeRequest["modelOverride"] = undefined;
  if ("modelOverride" in body && body.modelOverride !== undefined) {
    if (body.modelOverride === null) {
      modelOverride = null;
    } else if (typeof body.modelOverride === "object" && !Array.isArray(body.modelOverride)) {
      const provider = String((body.modelOverride as Record<string, unknown>).provider ?? "").trim();
      const model = String((body.modelOverride as Record<string, unknown>).model ?? "").trim();
      if (!provider || !model) {
        throw new PromptKitError(400, "INVALID_MODEL", "modelOverride 须为 null 或包含非空 provider 与 model");
      }
      modelOverride = { provider, model };
    } else {
      throw new PromptKitError(400, "INVALID_MODEL", "modelOverride 须为 null 或包含非空 provider 与 model");
    }
  }

  return {
    sessionId: typeof body.sessionId === "string" ? body.sessionId.trim() : "",
    draft,
    draftRev: typeof body.draftRev === "number" && Number.isFinite(body.draftRev) ? body.draftRev : 0,
    mode,
    customInstruction: typeof body.customInstruction === "string" ? body.customInstruction : undefined,
    prevOutput: typeof body.prevOutput === "string" ? body.prevOutput : undefined,
    feedback: typeof body.feedback === "string" ? body.feedback : undefined,
    round: typeof body.round === "number" && Number.isFinite(body.round) ? body.round : 1,
    modelOverride,
  };
}

interface RouteSpec {
  subPath: string;
  methods: readonly ("GET" | "POST")[];
  handler: (request: Request) => Promise<Response> | Response;
}

/** agentPresets / sessions 均为可选依赖：缺失时相关能力降级，不影响插件加载。 */
function optionalService(ctx: any, key: string): any {
  try {
    return ctx?.get?.(key, false) ?? ctx?.get?.(key) ?? null;
  } catch {
    return null;
  }
}

function searchParam(request: Request, name: string): string {
  try {
    return (new URL(request.url, "http://localhost").searchParams.get(name) ?? "").trim();
  } catch {
    return "";
  }
}

/**
 * 全部路由统一通过 `ctx.connection.fetch.register` 挂载在 `/api/prompt-kit/*`，
 * 直接继承宿主同源鉴权与 owner 校验链。
 */
export function registerPromptKitRoutes(
  ctx: any,
  store: PromptKitStore,
): Array<() => Promise<void> | void> {
  const connection = ctx?.connection;
  if (!connection?.fetch || typeof connection.fetch.register !== "function") {
    throw new Error("dsh-plugin-prompt-kit requires ctx.connection.fetch.register");
  }

  const routes: RouteSpec[] = [
    {
      subPath: "/bootstrap",
      methods: ["GET"],
      handler: async () => {
        const models = await listAvailableModels(ctx);
        return jsonResponse({
          ok: true,
          plugin: PLUGIN_NAME,
          dataDir: store.paths.dataDir,
          templates: store.listTemplates(),
          state: store.getState(),
          models,
        });
      },
    },
    {
      subPath: "/templates/save",
      methods: ["POST"],
      handler: async (request) => {
        const body = await parseJsonBody(request);
        const template = store.saveTemplate(body);
        return jsonResponse({ ok: true, template, templates: store.listTemplates() });
      },
    },
    {
      subPath: "/templates/toggle",
      methods: ["POST"],
      handler: async (request) => {
        const body = await parseJsonBody(request);
        const template = store.toggleTemplate(body);
        return jsonResponse({ ok: true, template, templates: store.listTemplates() });
      },
    },
    {
      subPath: "/templates/delete",
      methods: ["POST"],
      handler: async (request) => {
        const body = await parseJsonBody(request);
        const result = store.deleteTemplate(body.id);
        return jsonResponse({ ok: true, ...result, templates: store.listTemplates(), state: store.getState() });
      },
    },
    {
      subPath: "/templates/export",
      methods: ["GET"],
      handler: () => jsonResponse(store.exportTemplates()),
    },
    {
      subPath: "/templates/import",
      methods: ["POST"],
      handler: async (request) => {
        const body = await parseJsonBody(request);
        const result = store.importTemplates(body);
        return jsonResponse({
          ok: true,
          importedCount: result.imported.length,
          skippedCount: result.skippedCount,
          templates: result.templates,
        });
      },
    },
    {
      subPath: "/templates/history",
      methods: ["GET"],
      handler: (request) => {
        const templateId = searchParam(request, "id");
        return jsonResponse({ ok: true, templateId, revisions: store.listHistory(templateId) });
      },
    },
    {
      subPath: "/templates/rollback",
      methods: ["POST"],
      handler: async (request) => {
        const body = await parseJsonBody(request);
        const template = store.rollbackTemplate(body.id, body.revisionId);
        return jsonResponse({ ok: true, template, templates: store.listTemplates() });
      },
    },
    {
      subPath: "/presets",
      methods: ["GET"],
      handler: async (request) => {
        const sessionId = searchParam(request, "sessionId");
        const presetBindings = store.getState().presetBindings;
        const service = optionalService(ctx, "agentPresets");
        if (!service) {
          return jsonResponse({ ok: true, available: false, presets: [], current: null, presetBindings });
        }

        let presets: PresetInfo[] = [];
        try {
          const rows = await service.list();
          presets = (Array.isArray(rows) ? rows : [])
            .filter((row: any) => row && typeof row.id === "string" && row.id.trim())
            .map((row: any) => ({
              id: String(row.id),
              name: typeof row.name === "string" && row.name.trim() ? row.name : String(row.id),
              description: typeof row.description === "string" ? row.description : "",
              isDefault: Boolean(row.isDefault),
              broken: typeof row.broken === "string" ? row.broken : undefined,
            }));
        } catch {
          presets = [];
        }

        let current: string | null = null;
        const session = sessionId ? optionalService(ctx, "sessions")?.get?.(sessionId) : null;
        if (session) {
          try {
            const resolved = service.presetForSession(session);
            current = typeof resolved === "string" && resolved.trim() ? resolved.trim() : null;
          } catch {
            current = null;
          }
          if (!current) {
            const header = session.header ?? session;
            if (typeof header?.agentPreset === "string" && header.agentPreset.trim()) {
              current = header.agentPreset.trim();
            }
          }
        }

        return jsonResponse({ ok: true, available: true, presets, current, presetBindings });
      },
    },
    {
      subPath: "/state",
      methods: ["POST"],
      handler: async (request) => {
        const body = await parseJsonBody(request);
        const state = store.updateState(body);
        return jsonResponse({ ok: true, state });
      },
    },
    {
      subPath: "/optimize",
      methods: ["POST"],
      handler: async (request) => {
        const body = await parseJsonBody(request);
        const req = parseOptimizeRequest(body);
        const stream = createOptimizeStream(ctx, store, req, request.signal);
        return new Response(stream, {
          status: 200,
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            connection: "keep-alive",
          },
        });
      },
    },
  ];

  const disposers: Array<() => Promise<void> | void> = [];
  for (const spec of routes) {
    const dispose = connection.fetch.register({
      path: `${API_BASE}${spec.subPath}`,
      methods: spec.methods,
      requestBody: "buffered",
      fetch: async (request: Request): Promise<Response> => {
        try {
          return await spec.handler(request);
        } catch (err) {
          return handleError(err);
        }
      },
    });
    disposers.push(dispose);
  }
  return disposers;
}
