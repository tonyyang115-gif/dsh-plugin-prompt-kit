import type { OptimizeMode } from "../shared/types.ts";

export interface DiffSegment {
  kind: "same" | "add" | "del";
  text: string;
}

export const DIFF_MAX_TOTAL_CHARS = 3600;

/**
 * 仅「轻量润色」默认开启词级 Diff，其余结构化/扩写类模式默认关闭以减少噪点。
 */
export function defaultDiffForMode(mode: OptimizeMode): boolean {
  return mode === "polish";
}

function tokenize(input: string): string[] {
  if (typeof Intl !== "undefined" && typeof (Intl as any).Segmenter === "function") {
    const seg = new (Intl as any).Segmenter("zh", { granularity: "word" });
    return Array.from(seg.segment(input), (item: any) => String(item.segment));
  }
  return Array.from(input);
}

/**
 * 轻量词级 LCS Diff，超出阈值时回退为纯文本显示。
 */
export function computeWordDiff(
  source: string,
  target: string,
  enabled: boolean,
): { left: DiffSegment[]; right: DiffSegment[]; disabledBySize: boolean } {
  const disabledBySize = source.length + target.length > DIFF_MAX_TOTAL_CHARS;
  if (!enabled || disabledBySize) {
    return {
      left: [{ kind: "same", text: source }],
      right: [{ kind: "same", text: target }],
      disabledBySize,
    };
  }

  const a = tokenize(source);
  const b = tokenize(target);
  const m = a.length;
  const n = b.length;

  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const left: DiffSegment[] = [];
  const right: DiffSegment[] = [];
  const push = (arr: DiffSegment[], kind: DiffSegment["kind"], text: string) => {
    if (!text) return;
    const last = arr[arr.length - 1];
    if (last && last.kind === kind) last.text += text;
    else arr.push({ kind, text });
  };

  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && a[i] === b[j]) {
      push(left, "same", a[i]);
      push(right, "same", b[j]);
      i++;
      j++;
    } else if (i < m && (j === n || dp[i + 1][j] >= dp[i][j + 1])) {
      push(left, "del", a[i++]);
    } else {
      push(right, "add", b[j++]);
    }
  }
  return { left, right, disabledBySize: false };
}
