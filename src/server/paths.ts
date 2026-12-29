import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface PromptKitPaths {
  dshHome: string;
  dataDir: string;
  templatesPath: string;
  statePath: string;
  historyPath: string;
}

/**
 * 与 DSH 官方 `dsh-home-paths` 规则一致：优先读非空 `DSH_HOME`，否则回落 `~/.dsh`。
 */
export function resolveDshHome(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.DSH_HOME;
  if (typeof raw === "string" && raw.trim().length > 0) {
    return resolve(raw.trim());
  }
  return resolve(join(homedir(), ".dsh"));
}

export function resolvePromptKitPaths(env: NodeJS.ProcessEnv = process.env): PromptKitPaths {
  const dshHome = resolveDshHome(env);
  const dataDir = resolve(join(dshHome, "plugins", "prompt-kit"));
  return {
    dshHome,
    dataDir,
    templatesPath: join(dataDir, "templates.json"),
    statePath: join(dataDir, "state.json"),
    historyPath: join(dataDir, "history.json"),
  };
}

export function ensurePromptKitDir(paths: PromptKitPaths): void {
  if (!existsSync(paths.dataDir)) {
    mkdirSync(paths.dataDir, { recursive: true });
  }
}
