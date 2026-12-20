/**
 * Node import hooks for scripts and tests that load the app's TypeScript sources directly
 * (node --experimental-strip-types --import ./scripts/lib/register-ts.mjs …):
 * - "@/x" resolves to src/x(.ts|/index.ts), as in tsconfig paths
 * - extensionless relative imports from .ts files resolve to .ts
 * - "server-only" becomes an empty module (it only guards Next.js client bundles)
 */
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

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
