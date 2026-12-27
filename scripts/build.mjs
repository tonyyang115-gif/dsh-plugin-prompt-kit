import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const outDir = resolve(rootDir, "lib");

// 优先加载本工程 esbuild，离线无 node_modules 时回退复用同工作区已有工具链
function loadEsbuild() {
  const candidates = [
    resolve(rootDir, "package.json"),
    resolve(rootDir, "../dsh-plugin-media-workbench/package.json"),
    resolve(rootDir, "../dsh-media-workbench-p0/package.json"),
  ];
  for (const pkgPath of candidates) {
    if (!existsSync(pkgPath)) continue;
    try {
      return createRequire(pkgPath)("esbuild");
    } catch {
      // 继续尝试下一个候选位置
    }
  }
  throw new Error("esbuild not found; install esbuild in this package first");
}

const esbuild = loadEsbuild();

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

// 1. 构建 Node 宿主端主入口
await esbuild.build({
  entryPoints: [resolve(rootDir, "src/index.ts")],
  outfile: resolve(outDir, "index.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  external: ["@deepseek-ai/*", "node:*"],
});

// 2. 构建浏览器客户端入口，遵循 DSH window.__ModuleLoader__ 契约
await esbuild.build({
  entryPoints: [resolve(rootDir, "src/client/index.tsx")],
  outfile: resolve(outDir, "client.js"),
  bundle: true,
  platform: "browser",
  format: "cjs",
  target: "es2022",
  jsx: "automatic",
  sourcemap: true,
  external: ["react", "react-dom", "react/jsx-runtime", "@deepseek-ai/cordis"],
  banner: {
    js: [
      "window.__ModuleLoader__.load({",
      '  id: "dsh-plugin-prompt-kit",',
      "  factory: (require) => {",
      "    var module = { exports: {} };",
      "    var exports = module.exports;",
    ].join("\n"),
  },
  footer: {
    js: ["    return module.exports;", "  }", "});"].join("\n"),
  },
});

console.log("[dsh-plugin-prompt-kit] build complete: lib/index.js, lib/client.js");
