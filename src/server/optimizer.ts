import type {} from "@deepseek-ai/dsh-llm";
import type {
  ModelRef,
  OptimizeFinishReason,
  OptimizeMode,
  OptimizeModelOption,
  OptimizeRequest,
  OptimizeStreamEvent,
} from "../shared/types.ts";
import { PromptKitError, type PromptKitStore } from "./store.ts";

// 向 @deepseek-ai/dsh-llm 的空可合并接口注册本插件辅助调用标识
declare module "@deepseek-ai/dsh-llm" {
  interface LlmRequestPurposeMap {
    "prompt-kit-optimize": true;
  }
}

const MAX_OUTPUT_TOKENS = 2048;

const BASE_GUARDRAILS = [
  "你是一名专业的提示词编辑助手。",
  "输出规则：只返回优化后的提示词正文，不要附带任何解释、开场白、总结或多余的 Markdown 代码围栏。",
  "保真规则：原样保留用户正文中的所有 {{变量}} 占位符、专有名词、文件路径、URL、数值与代码标识符；不要捏造用户未表达的事实前提。",
].join("\n");

const MODE_INSTRUCTIONS: Record<OptimizeMode, string> = {
  polish:
    "当前模式：轻量润色。修正语病与模糊口语，使表达自然清晰、直接可读，篇幅与原文相近。",
  structure:
    "当前模式：结构化改写。将零散需求整理为清晰的任务目标、背景/依据、具体要求与输出格式（可用简明小标题或列表）。若原文很短，可合理补全必要骨架，建议控制在 800–1500 字以内。",
  constraints:
    "当前模式：补全约束。保留核心任务，补充防幻觉、边界条件、事实保真与缺失信息标注要求，使输出更稳健可控；建议控制在 800–1500 字以内。",
  system:
    "当前模式：编写系统提示词。将需求改写为第二人称角色说明（你是…、你的职责…、工作原则与边界…），忠实保留原意与全部约束。",
  custom:
    "当前模式：自定义改写。严格按用户指定的额外改写要求处理原文，不丢关键信息。",
};

function safeGet(ctx: any, key: string): any {
  if (!ctx || typeof ctx !== "object") return undefined;
  if (typeof ctx.get === "function") {
    try {
      const val = ctx.get(key, false);
      if (val !== undefined) return val;
    } catch {
      // ignore
    }
    try {
      const val = ctx.get(key);
      if (val !== undefined) return val;
    } catch {
      // ignore
    }
  }
  try {
    return ctx[key];
  } catch {
    return undefined;
  }
}

export async function listAvailableModels(ctx: any): Promise<OptimizeModelOption[]> {
  const llm = safeGet(ctx, "llm");
  if (!llm || typeof llm.listProviders !== "function") return [];

  let providers: Array<{ id?: string; name?: string }> = [];
  try {
    const raw = await llm.listProviders();
    providers = Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }

  const options: OptimizeModelOption[] = [];
  for (const p of providers) {
    const providerId = String(p?.id ?? "").trim();
    if (!providerId) continue;
    const providerName = String(p?.name ?? providerId);
    if (typeof llm.listModels !== "function") continue;
    try {
      const models = await llm.listModels(providerId);
      if (!Array.isArray(models)) continue;
      for (const m of models) {
        const modelId = String(m?.id ?? "").trim();
        if (!modelId) continue;
        const modelName = String(m?.name ?? modelId);
        const lower = `${modelId} ${modelName}`.toLowerCase();
        options.push({
          provider: providerId,
          model: modelId,
          label: `${modelName}（${providerName}）`,
          providerName,
          isReasoning: /reasoner|thinking|\br1\b/.test(lower),
        });
      }
    } catch {
      // 单个 provider 枚举失败不影响其余选项
    }
  }
  return options;
}

export function resolveTargetModel(
  ctx: any,
  store: PromptKitStore,
  req: OptimizeRequest,
): ModelRef {
  // 1. 显式指定模型
  if (req.modelOverride && req.modelOverride.provider && req.modelOverride.model) {
    return {
      provider: req.modelOverride.provider.trim(),
      model: req.modelOverride.model.trim(),
    };
  }
  // 2. 仅当未传 modelOverride（undefined）时读取已保存偏好；显式 null 强制跳过偏好跟随当前会话
  if (req.modelOverride === undefined) {
    const saved = store.getState().optimizeModel;
    if (saved?.provider && saved?.model) {
      return { provider: saved.provider, model: saved.model };
    }
  }
  // 3. 当前会话模型
  const agents = safeGet(ctx, "agents");
  const agent = req.sessionId && typeof agents?.get === "function" ? agents.get(req.sessionId) : undefined;
  const current = agent?.model?.current?.();
  if (current?.provider && current?.model) {
    return {
      provider: String(current.provider),
      model: String(current.model),
    };
  }
  throw new PromptKitError(
    400,
    "MODEL_UNAVAILABLE",
    "未能解析当前会话模型，请在优化面板右上角手动选择一个可用模型",
  );
}

function buildSystemPrompt(mode: OptimizeMode): string {
  return `${BASE_GUARDRAILS}\n\n${MODE_INSTRUCTIONS[mode]}`;
}

function buildUserContent(req: OptimizeRequest): string {
  if (req.prevOutput && req.feedback?.trim()) {
    return [
      "请基于上一版优化结果继续微调，并保持原始事实与占位符不变。",
      `上一版优化结果：\n${req.prevOutput}`,
      `本轮微调要求：\n${req.feedback.trim()}`,
    ].join("\n\n");
  }
  if (req.mode === "custom" && req.customInstruction?.trim()) {
    return `改写要求：\n${req.customInstruction.trim()}\n\n待优化草稿：\n${req.draft}`;
  }
  return `待优化草稿：\n${req.draft}`;
}

function mapFinishReason(reasonKind: string | undefined): {
  finishReason: OptimizeFinishReason;
  truncated: boolean;
} {
  switch (reasonKind) {
    case "stop":
      return { finishReason: "stop", truncated: false };
    case "max-tokens":
      return { finishReason: "max-tokens", truncated: true };
    case "aborted":
      return { finishReason: "aborted", truncated: false };
    case "error":
      return { finishReason: "error", truncated: false };
    // 防御性兜底：宿主未来扩展的 finish reason（如 tool-calls）在无工具优化流中视为异常终止
    default:
      return { finishReason: "error", truncated: false };
  }
}

export function createOptimizeStream(
  ctx: any,
  store: PromptKitStore,
  req: OptimizeRequest,
  signal: AbortSignal,
): ReadableStream<Uint8Array> {
  const llm = safeGet(ctx, "llm");
  if (!llm) {
    throw new PromptKitError(503, "LLM_UNAVAILABLE", "宿主 LLM 服务不可用");
  }

  const target = resolveTargetModel(ctx, store, req);
  const encoder = new TextEncoder();
  const round = typeof req.round === "number" && req.round >= 1 ? req.round : 1;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: OptimizeStreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore already closed stream
        }
      };

      try {
        const baseConfig: Record<string, unknown> = {
          provider: target.provider,
          model: target.model,
          maxTokens: MAX_OUTPUT_TOKENS,
        };
        const system = buildSystemPrompt(req.mode);
        const userText = buildUserContent(req);
        let hasReasoning = /reasoner|thinking|\br1\b/i.test(target.model);

        let streamIterable: AsyncIterable<any>;
        if (typeof llm.prepareCall === "function") {
          // 通过 configure 回调在单代 adapter 绑定内选定最低 reasoningEffort，并用 prepared.config 发起调用防 INVALID_PREPARED_CALL
          const prepared = await llm.prepareCall(
            baseConfig,
            signal,
            (controls: Record<string, unknown>, modelInfo: any) => {
              const efforts = modelInfo?.reasoning?.efforts;
              if (Array.isArray(efforts) && efforts.length > 0) {
                hasReasoning = true;
                return { ...controls, reasoningEffort: efforts[0].id };
              }
              return controls;
            },
          );
          if (Array.isArray(prepared?.model?.reasoning?.efforts) && prepared.model.reasoning.efforts.length > 0) {
            hasReasoning = true;
          }
          const finalConfig = prepared?.config ?? baseConfig;
          streamIterable = prepared.stream({
            ...finalConfig,
            system,
            messages: [{ role: "user", content: [{ type: "text", text: userText }] }],
            signal,
            purpose: "prompt-kit-optimize",
            ...(req.sessionId ? { sessionId: req.sessionId } : {}),
          });
        } else {
          streamIterable = llm.stream({
            ...baseConfig,
            system,
            messages: [{ role: "user", content: [{ type: "text", text: userText }] }],
            signal,
            purpose: "prompt-kit-optimize",
            ...(req.sessionId ? { sessionId: req.sessionId } : {}),
          });
        }

        send({
          type: "meta",
          provider: target.provider,
          model: target.model,
          isReasoningFiltered: hasReasoning,
          draftRev: req.draftRev,
          round,
        });

        let finished = false;
        for await (const chunk of streamIterable) {
          if (signal.aborted) {
            send({ type: "done", finishReason: "aborted", truncated: false });
            finished = true;
            break;
          }
          if (!chunk || typeof chunk !== "object") continue;
          if (chunk.type === "text-delta" && typeof chunk.text === "string" && chunk.text.length > 0) {
            send({ type: "delta", text: chunk.text });
          } else if (chunk.type === "reasoning-delta") {
            // 丢弃思考链，避免阻塞正文流式输出
            continue;
          } else if (chunk.type === "finish") {
            const mapped = mapFinishReason(chunk.reason?.kind);
            const errMsg =
              chunk.reason?.kind === "error" || chunk.reason?.kind === "aborted"
                ? chunk.reason?.failure?.message
                : mapped.finishReason === "error" && chunk.reason?.kind
                  ? `未预期的结束状态：${String(chunk.reason.kind)}`
                  : undefined;
            send({
              type: "done",
              finishReason: mapped.finishReason,
              truncated: mapped.truncated,
              ...(errMsg ? { error: errMsg } : {}),
            });
            finished = true;
            break;
          }
        }

        if (!finished) {
          send(
            signal.aborted
              ? { type: "done", finishReason: "aborted", truncated: false }
              : {
                  type: "done",
                  finishReason: "error",
                  truncated: false,
                  error: "模型流未返回终止事件，输出可能不完整",
                },
          );
        }
      } catch (err) {
        if (signal.aborted) {
          send({ type: "done", finishReason: "aborted", truncated: false });
        } else {
          const message = err instanceof Error ? err.message : String(err);
          send({ type: "done", finishReason: "error", truncated: false, error: message });
        }
      } finally {
        close();
      }
    },
  });
}
