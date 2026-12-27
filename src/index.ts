import { PLUGIN_NAME } from "./shared/types.ts";
import { resolvePromptKitPaths } from "./server/paths.ts";
import { registerPromptKitRoutes } from "./server/routes.ts";
import { PromptKitStore } from "./server/store.ts";

export const name = PLUGIN_NAME;
export const inject = ["connection", "agents", "llm"];

export function apply(ctx: any): void {
  const paths = resolvePromptKitPaths();
  const store = new PromptKitStore(paths);
  const routeDisposers = registerPromptKitRoutes(ctx, store);

  ctx.effect(
    () => () => {
      for (const dispose of routeDisposers.splice(0)) {
        try {
          void dispose?.();
        } catch {
          // 忽略卸载阶段的路由释放异常
        }
      }
    },
    "dsh-plugin-prompt-kit: route cleanup",
  );
}
