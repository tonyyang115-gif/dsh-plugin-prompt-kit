import {
  REL_BASE,
  type BootstrapPayload,
  type OptimizeRequest,
  type OptimizeStreamEvent,
  type PromptKitState,
  type PromptTemplate,
  type PresetsPayload,
  type TemplateRevision,
  type TemplateScene,
} from "../shared/types.ts";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(
  subPath: string,
  init?: { method?: "GET" | "POST"; body?: unknown },
): Promise<T> {
  const res = await fetch(`${REL_BASE}${subPath}`, {
    method: init?.method ?? "GET",
    credentials: "same-origin",
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });

  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok || parsed?.ok === false) {
    throw new ApiError(
      res.status,
      String(parsed?.code ?? `HTTP_${res.status}`),
      String(parsed?.error ?? (text || `请求失败 (${res.status})`)),
    );
  }
  return parsed as T;
}

export const promptKitApi = {
  bootstrap(): Promise<BootstrapPayload> {
    return requestJson<BootstrapPayload>("/bootstrap");
  },

  saveTemplate(input: {
    id?: string;
    name: string;
    description: string;
    scene: TemplateScene;
    icon?: string;
    body: string;
    starred?: boolean;
  }): Promise<{ ok: true; template: PromptTemplate; templates: PromptTemplate[] }> {
    return requestJson("/templates/save", { method: "POST", body: input });
  },

  toggleTemplate(input: {
    id: string;
    enabled?: boolean;
    starred?: boolean;
    order?: number;
  }): Promise<{ ok: true; template: PromptTemplate; templates: PromptTemplate[] }> {
    return requestJson("/templates/toggle", { method: "POST", body: input });
  },

  deleteTemplate(id: string): Promise<{
    ok: true;
    deletedId: string;
    templates: PromptTemplate[];
    state: PromptKitState;
  }> {
    return requestJson("/templates/delete", { method: "POST", body: { id } });
  },

  exportTemplates(): Promise<{ version: number; templates: PromptTemplate[] }> {
    return requestJson("/templates/export");
  },

  importTemplates(payload: unknown): Promise<{
    ok: true;
    importedCount: number;
    skippedCount: number;
    templates: PromptTemplate[];
  }> {
    return requestJson("/templates/import", { method: "POST", body: payload });
  },

  updateState(patch: Partial<PromptKitState>): Promise<{ ok: true; state: PromptKitState }> {
    return requestJson("/state", { method: "POST", body: patch });
  },

  getHistory(id: string): Promise<{ ok: true; templateId: string; revisions: TemplateRevision[] }> {
    return requestJson(`/templates/history?id=${encodeURIComponent(id)}`);
  },

  rollbackTemplate(
    id: string,
    revisionId: string,
  ): Promise<{ ok: true; template: PromptTemplate; templates: PromptTemplate[] }> {
    return requestJson("/templates/rollback", { method: "POST", body: { id, revisionId } });
  },

  getPresets(sessionId: string): Promise<PresetsPayload> {
    return requestJson(`/presets?sessionId=${encodeURIComponent(sessionId)}`);
  },

  /**
   * 消费宿主 SSE 流式优化响应，按 `\n\n` 分帧解析 `data:` JSON。
   */
  async streamOptimize(
    req: OptimizeRequest,
    signal: AbortSignal,
    onEvent: (event: OptimizeStreamEvent) => void,
  ): Promise<void> {
    const res = await fetch(`${REL_BASE}/optimize`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream",
      },
      body: JSON.stringify(req),
      signal,
    });

    if (!res.ok) {
      const text = await res.text();
      let parsed: any = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }
      throw new ApiError(
        res.status,
        String(parsed?.code ?? `HTTP_${res.status}`),
        String(parsed?.error ?? (text || `优化请求失败 (${res.status})`)),
      );
    }

    if (!res.body) {
      throw new ApiError(500, "NO_STREAM", "响应不包含可读流");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const flushFrame = (frame: string) => {
      for (const line of frame.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          onEvent(JSON.parse(raw) as OptimizeStreamEvent);
        } catch {
          // 忽略无法解析的异常帧
        }
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sepIndex: number;
        while ((sepIndex = buffer.indexOf("\n\n")) !== -1) {
          flushFrame(buffer.slice(0, sepIndex));
          buffer = buffer.slice(sepIndex + 2);
        }
      }
      // 冲刷流末尾解码残留与可能缺少尾随 \n\n 的最后一帧
      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const frame of buffer.split("\n\n")) {
          if (frame.trim()) flushFrame(frame);
        }
      }
    } finally {
      reader.releaseLock();
    }
  },
};
