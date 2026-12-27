import type { ParsedVar } from "./types.ts";

// 不跨行匹配，避免正文意外跨段括号被误解析为变量
export const VAR_PATTERN = /\{\{([^{}\n]+)\}\}/g;

/**
 * 解析单个变量占位符：
 * - {{变量名}} -> text
 * - {{变量名:默认值}} -> text（带默认值）
 * - {{变量名:选项1|选项2}} -> select
 * - {{变量名:date}} -> date
 */
export function parseVarToken(raw: string): ParsedVar {
  const idx = raw.indexOf(":");
  if (idx === -1) {
    return { raw, key: raw.trim(), type: "text", options: null, defaultValue: "" };
  }
  const key = raw.slice(0, idx).trim();
  const spec = raw.slice(idx + 1).trim();
  if (spec.toLowerCase() === "date") {
    return { raw, key, type: "date", options: null, defaultValue: "" };
  }
  if (spec.includes("|")) {
    const options = spec
      .split("|")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (options.length > 0) {
      return { raw, key, type: "select", options, defaultValue: options[0] };
    }
  }
  return { raw, key, type: "text", options: null, defaultValue: spec };
}

/**
 * 提取并去重模板中的全部变量；同名变量保留定义更丰富的 token。
 */
export function parseVars(body: string): ParsedVar[] {
  const map = new Map<string, ParsedVar>();
  const source = String(body ?? "");
  for (const match of source.matchAll(VAR_PATTERN)) {
    const info = parseVarToken(match[1]);
    if (!info.key) continue;
    const prev = map.get(info.key);
    const prevPlain = prev && prev.type === "text" && prev.defaultValue === "";
    const currRich = info.type !== "text" || info.defaultValue !== "";
    if (!prev || (prevPlain && currRich)) {
      map.set(info.key, info);
    }
  }
  return [...map.values()];
}

/**
 * 用填写值渲染模板正文；未填变量保留 `{{key}}` 原样。
 */
export function renderTemplateText(body: string, values: Record<string, string>): string {
  return String(body ?? "").replace(VAR_PATTERN, (_whole, raw: string) => {
    const info = parseVarToken(raw);
    if (!info.key) return _whole;
    const val = values[info.key];
    return typeof val === "string" && val.trim().length > 0 ? val.trim() : `{{${info.key}}}`;
  });
}

/**
 * 返回当前仍为空值的唯一变量名列表。
 */
export function findEmptyVars(body: string, values: Record<string, string>): string[] {
  const empty: string[] = [];
  for (const v of parseVars(body)) {
    const val = values[v.key];
    if (typeof val !== "string" || val.trim().length === 0) {
      empty.push(v.key);
    }
  }
  return empty;
}
