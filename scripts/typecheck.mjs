import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");

function findFirst(candidates) {
  return candidates.find((p) => existsSync(p)) ?? null;
}

const fallbackModules = resolve(rootDir, "../dsh-doubaowork-connect/node_modules");
const fallbackReactDomTypes = resolve(rootDir, "../workbuddy-local-models/node_modules/@types/react-dom");
const tscBin = findFirst([
  resolve(rootDir, "node_modules/.bin/tsc"),
  resolve(fallbackModules, ".bin/tsc"),
]);
if (!tscBin) {
  throw new Error("未找到可用的 tsc，请先安装 typescript");
}

const tmpDir = mkdtempSync(join(tmpdir(), "pk-tsc-"));
try {
  // 在临时目录建立最小 @types 与 @deepseek-ai/dsh-llm 包解析视图，零侵入主工程
  const typesDir = join(tmpDir, "types");
  mkdirSync(typesDir, { recursive: true });
  for (const name of ["node", "react"]) {
    const src = findFirst([
      resolve(rootDir, "node_modules/@types", name),
      resolve(fallbackModules, "@types", name),
    ]);
    if (src) symlinkSync(src, join(typesDir, name));
  }
  const reactDomSrc = findFirst([
    resolve(rootDir, "node_modules/@types/react-dom"),
    fallbackReactDomTypes,
  ]);
  if (reactDomSrc) symlinkSync(reactDomSrc, join(typesDir, "react-dom"));

  const dshLlmPkg = findFirst([
    resolve(rootDir, "node_modules/@deepseek-ai/dsh-llm"),
    resolve(fallbackModules, "@deepseek-ai/dsh-llm"),
  ]);
  const paths = {};
  if (dshLlmPkg) {
    const indexEntry = resolve(dshLlmPkg, "lib/types/index.d.ts");
    if (existsSync(indexEntry)) {
      paths["@deepseek-ai/dsh-llm"] = [indexEntry];
    }
  }

  const tsconfig = {
    compilerOptions: {
      noEmit: true,
      strict: true,
      skipLibCheck: true,
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "bundler",
      jsx: "react-jsx",
      allowImportingTsExtensions: true,
      typeRoots: [typesDir],
      types: ["node", "react", "react-dom"],
      ...(Object.keys(paths).length > 0 ? { paths } : {}),
    },
    include: [
      resolve(rootDir, "src/**/*.ts"),
      resolve(rootDir, "src/**/*.tsx"),
    ],
  };

  const cfgPath = join(tmpDir, "tsconfig.json");
  writeFileSync(cfgPath, JSON.stringify(tsconfig, null, 2), "utf8");
  execFileSync(tscBin, ["-p", cfgPath], { stdio: "inherit" });
  console.log("[dsh-plugin-prompt-kit] typecheck passed (all src/**/*.ts & src/**/*.tsx)");
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
