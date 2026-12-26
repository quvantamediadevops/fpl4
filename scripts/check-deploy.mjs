/**
 * Pre-deploy guard. Run automatically by `npm run deploy`.
 * Fails fast instead of publishing a misconfigured Worker. Prints no secret values.
 */
import { readFileSync } from "node:fs";

const problems = [];

// 1. Public site URL is baked into Open Graph share previews (absolute image URLs) at build time.
const url = process.env.NEXT_PUBLIC_SITE_URL ?? "";
if (!/^https:\/\/[^/]+\.[^/]+/.test(url) || /localhost|127\.0\.0\.1|example\.com/.test(url)) {
  problems.push(
    "NEXT_PUBLIC_SITE_URL must be the production https URL (e.g. https://cricket.deeptiranjan.com). " +
      "Set it in .env.production or in the shell for this command.",
  );
}

// 2. KV namespace for the data cache must be a real id.
// Reads a JSONC file (comments outside strings and trailing commas removed); null if unreadable.
function readJsonc(file) {
  try {
    const raw = readFileSync(new URL(file, import.meta.url), "utf8");
    return JSON.parse(raw.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, str) => str ?? "").replace(/,(\s*[}\]])/g, "$1"));
  } catch {
    return null;
  }
}
const wrangler = readJsonc("../wrangler.jsonc");
if (!wrangler) problems.push("wrangler.jsonc could not be parsed.");
if (wrangler) {
  const kv = (wrangler.kv_namespaces ?? []).filter((n) => n.binding === "NEXT_INC_CACHE_KV");
  if (kv.length !== 1) {
    problems.push(`wrangler.jsonc: expected exactly one kv_namespaces entry with binding "NEXT_INC_CACHE_KV", found ${kv.length}.`);
  } else if (!/^[0-9a-f]{32}$/.test(kv[0].id ?? "")) {
    problems.push("wrangler.jsonc: NEXT_INC_CACHE_KV id is not a real namespace id (32 hex characters). Run: npx wrangler kv namespace create NEXT_INC_CACHE_KV");
  } else {
    console.log(`✓ KV binding NEXT_INC_CACHE_KV → ${kv[0].id}${kv[0].remote ? " (remote: true — local dev would use production KV)" : ""}`);
  }
}

// 3. Production Worker name: Git-connected builds deploy only when this matches the dashboard Worker.
const PRODUCTION_WORKER = "fpl4";
if (wrangler && wrangler.name !== PRODUCTION_WORKER) {
  problems.push(`wrangler.jsonc: "name" is "${wrangler.name}" but the production Worker is "${PRODUCTION_WORKER}".`);
}

// 4. Auction: D1 database id must be real, and the custom entry must be in place.
if (wrangler) {
  const d1 = (wrangler.d1_databases ?? []).filter((d) => d.binding === "AUCTION_DB");
  if (d1.length !== 1) {
    problems.push('wrangler.jsonc: expected exactly one d1_databases entry with binding "AUCTION_DB".');
  } else if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(d1[0].database_id ?? "")) {
    problems.push(
      "wrangler.jsonc: AUCTION_DB database_id is still the placeholder — the production D1 database has not been created yet. " +
        "With approval: npx wrangler d1 create fpl-auction --location apac, paste its database_id into wrangler.jsonc, " +
        "then npx wrangler d1 migrations apply AUCTION_DB --remote. Do not push until this is done.",
    );
  } else {
    console.log(`✓ D1 binding AUCTION_DB → ${d1[0].database_name} (${d1[0].database_id})`);
  }
  const dob = (wrangler.durable_objects?.bindings ?? []).some((b) => b.name === "AUCTION_ROOM" && b.class_name === "AuctionRoom");
  if (!dob) problems.push('wrangler.jsonc: Durable Object binding AUCTION_ROOM → AuctionRoom is missing.');
  // A remote binding would make the local preview (and its HARD RESET) act on the production database.
  if ((wrangler.d1_databases ?? []).some((d) => d.remote)) problems.push('wrangler.jsonc: a D1 binding has "remote": true. Remove it: local development must never use the production database.');
  if (wrangler.main !== "worker.ts") problems.push('wrangler.jsonc: "main" must be "worker.ts" (it wraps OpenNext and exports AuctionRoom).');
  if (wrangler.keep_vars !== true) problems.push('wrangler.jsonc: "keep_vars": true is missing (dashboard variables would be removed on deploy).');
}

// 5. Worker Previews (every branch except main, via `npx wrangler preview`): preview-only D1 and KV,
//    never the production ones, and the migrations config must target that same preview database.
if (wrangler) {
  const before = problems.length;
  const p = wrangler.previews;
  const prodKv = (wrangler.kv_namespaces ?? []).find((n) => n.binding === "NEXT_INC_CACHE_KV");
  const prodDb = (wrangler.d1_databases ?? []).find((d) => d.binding === "AUCTION_DB");
  const kv = (p?.kv_namespaces ?? []).filter((n) => n.binding === "NEXT_INC_CACHE_KV");
  const db = (p?.d1_databases ?? []).filter((d) => d.binding === "AUCTION_DB");
  const room = (p?.durable_objects?.bindings ?? []).find((b) => b.name === "AUCTION_ROOM");
  const missingVars = Object.keys(wrangler.vars ?? {}).filter((k) => !(k in (p?.vars ?? {})));
  if (!p || typeof p !== "object") {
    problems.push('wrangler.jsonc: the "previews" block is missing (Workers Builds deploys other branches with `npx wrangler preview`).');
  } else {
    if (missingVars.length) problems.push(`wrangler.jsonc: previews.vars is missing ${missingVars.join(", ")}.`);
    if (kv.length !== 1 || !/^[0-9a-f]{32}$/.test(kv[0].id ?? "")) problems.push("wrangler.jsonc: previews needs one NEXT_INC_CACHE_KV binding with the preview-only namespace id.");
    else if (kv[0].id === prodKv?.id) problems.push("wrangler.jsonc: previews NEXT_INC_CACHE_KV is the PRODUCTION namespace. Previews must use the preview-only namespace.");
    if (db.length !== 1 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(db[0].database_id ?? "")) {
      problems.push("wrangler.jsonc: previews needs one AUCTION_DB binding with the preview-only database id.");
    } else if (db[0].database_id === prodDb?.database_id || db[0].database_name === prodDb?.database_name) {
      problems.push("wrangler.jsonc: previews AUCTION_DB is the PRODUCTION auction database. Previews must use the preview-only database.");
    } else if (db[0].remote) {
      problems.push('wrangler.jsonc: previews AUCTION_DB has "remote": true. Remove it.');
    }
    if (!room || room.class_name !== "AuctionRoom" || room.script_name) {
      problems.push("wrangler.jsonc: previews needs the AUCTION_ROOM → AuctionRoom binding (no script_name), so each Preview gets its own AuctionRoom.");
    }
    const mig = readJsonc("../wrangler.preview-migrations.jsonc");
    const mdb = mig?.d1_databases ?? [];
    if (!mig) problems.push("wrangler.preview-migrations.jsonc could not be parsed.");
    else if (mig.name === PRODUCTION_WORKER || mig.main) problems.push(`wrangler.preview-migrations.jsonc must not be deployable (no "main", not named ${PRODUCTION_WORKER}).`);
    else if (mdb.length !== 1 || mdb[0].database_id !== db[0]?.database_id || mdb[0].database_name !== db[0]?.database_name) {
      problems.push("wrangler.preview-migrations.jsonc must point at the same preview-only database as previews.d1_databases in wrangler.jsonc.");
    }
  }
  if (problems.length === before) {
    console.log(`✓ Previews → D1 ${db[0].database_name} (${db[0].database_id}), KV ${kv[0].id}, own AuctionRoom per Preview; no production resource shared`);
  }
}

if (problems.length) {
  console.error("✗ Not ready to deploy:\n  - " + problems.join("\n  - "));
  process.exit(1);
}
console.log(`✓ Deploy config OK (Worker ${wrangler.name}, site URL ${url})`);
console.log(`  Reminder: these must exist on ${PRODUCTION_WORKER} (secrets or dashboard runtime variables): GOOGLE_SHEETS_SPREADSHEET_ID, GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL, GOOGLE_SHEETS_PRIVATE_KEY, VICTORY_CUP_GOOGLE_SHEET_ID, VICTORY_CUP_GOOGLE_SHEET_GID, AUCTION_ADMINS, AUCTION_SESSION_SECRET, and AUCTION_SUPER_ADMINS for the hard reset (check: npx wrangler secret list --name ${PRODUCTION_WORKER}).`);
console.log("  Reminder: apply auction migrations before deploying, after the verified backup in docs/victory-cup-migration.md: npx wrangler d1 migrations apply AUCTION_DB --remote");
