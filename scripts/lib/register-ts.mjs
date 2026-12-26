import { register } from "node:module";
register("./ts-resolve.mjs", import.meta.url);
// Stack traces point at the TypeScript source lines (the hooks emit inline source maps).
process.setSourceMapsEnabled(true);
