/**
 * Node import hooks for scripts and tests that load the app's TypeScript sources directly
 * (node --import ./scripts/lib/register-ts.mjs …):
 * - "@/x" resolves to src/x(.ts|/index.ts), as in tsconfig paths
 * - extensionless relative imports from .ts files resolve to .ts
 * - "server-only" becomes an empty module (it only guards Next.js client bundles)
 * - .ts files are compiled with the project's own TypeScript, so every syntax works (e.g. parameter properties)
 *   and no Node TypeScript flag is needed: Node 26 removed --experimental-transform-types.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));
const asTs = (base) => [`${base}.ts`, `${base}/index.ts`, base].find((p) => existsSync(p) && !p.endsWith("/"));

export async function resolve(specifier, context, next) {
  if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
  if (specifier.startsWith("@/")) {
    const file = asTs(SRC + specifier.slice(2));
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  if (specifier.startsWith(".") && context.parentURL?.endsWith(".ts") && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    const file = asTs(fileURLToPath(new URL(specifier, context.parentURL)));
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (!url.startsWith("file:") || !url.endsWith(".ts") || url.includes("/node_modules/")) return next(url, context);
  const file = fileURLToPath(url);
  const { outputText } = ts.transpileModule(await readFile(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, inlineSourceMap: true, inlineSources: true },
  });
  return { format: "module", source: outputText, shortCircuit: true };
}
