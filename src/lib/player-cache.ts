import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { SheetsError } from "@/lib/google-sheets";
import type { PlayerDataset } from "@/types/player";

/*
 * Shared cache for public player datasets (one per data source).
 *
 *   memory (per isolate) ──► Cloudflare KV (shared by every isolate) ──► Google Sheets
 *
 * - Fresh for `ttlSeconds` (default 300). After that the cached copy is still served
 *   immediately and ONE background refresh runs (stale-while-revalidate).
 * - Concurrent callers share a single in-flight refresh (single-flight), and a short KV
 *   lock stops several isolates refreshing at once.
 * - If Google fails (429, 5xx, network) the last known good copy keeps being served for
 *   up to 7 days (stale-if-error), and refreshes pause for Retry-After or a cooldown so
 *   no isolate hammers Google while it is rate limiting.
 * Only the public dataset (name, role, photo reference) is stored. No credentials.
 * Each source (FPL registrations, Victory Cup players, …) has its own memory slot and KV keys,
 * so two tournaments never evict or overwrite each other.
 */

/** Any public dataset this cache can hold. */
export interface CacheableDataset {
  players: unknown[];
  stats: object;
  fetchedAt: string;
}

/** KV key prefix of the FPL Season 4 registrations (unchanged, so existing cached copies stay valid). */
export const FPL_NAMESPACE = "fpl:s4:players";

// Keys include a hash of spreadsheet id + tab GID, so data cached from one source
// is never served after the configuration points at another tab.
const keys = (namespace: string, source: string) => ({
  data: `${namespace}:v2:${source}`,
  lock: `${namespace}:refresh-lock:${source}`,
  cooldown: `${namespace}:cooldown:${source}`,
});
const KEEP_SECONDS = 7 * 24 * 60 * 60;
const LOCK_SECONDS = 60; // KV minimum TTL
const DEFAULT_COOLDOWN_SECONDS = { rate_limited: 60, other: 20 } as const;

interface Entry<T> {
  v: 2;
  storedAt: number;
  data: T;
}

interface KV {
  get(key: string, type: "text"): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

// Kept on globalThis: OpenNext bundles pages and route handlers as separate module
// graphs, so plain module variables would exist once per bundle, not once per isolate.
interface IsolateState {
  source: string;
  memory: Entry<CacheableDataset> | null;
  inflight: Promise<Entry<CacheableDataset>> | null;
  cooldownUntil: number;
}
const states: Map<string, IsolateState> = ((globalThis as unknown as { __fplPlayerCaches?: Map<string, IsolateState> }).__fplPlayerCaches ??=
  new Map());

/** The isolate's slot for one namespace; a new source within it starts a fresh cache. */
function slot(namespace: string, source: string): IsolateState {
  let state = states.get(namespace);
  if (!state) {
    state = { source, memory: null, inflight: null, cooldownUntil: 0 };
    states.set(namespace, state);
  }
  if (state.source !== source) {
    state.source = source;
    state.memory = null;
    state.cooldownUntil = 0;
  }
  return state;
}

function cf(): { kv: KV | null; waitUntil: ((p: Promise<unknown>) => void) | null } {
  try {
    const { env, ctx } = getCloudflareContext();
    const kv = (env as unknown as Record<string, KV | undefined>).NEXT_INC_CACHE_KV ?? null;
    return { kv, waitUntil: ctx ? (p) => ctx.waitUntil(p) : null };
  } catch {
    return { kv: null, waitUntil: null }; // plain `next start`: memory only
  }
}

function isEntry(value: unknown): value is Entry<CacheableDataset> {
  const e = value as Entry<CacheableDataset> | null;
  return !!e && e.v === 2 && typeof e.storedAt === "number" && Array.isArray(e.data?.players) && !!e.data.stats;
}

async function readShared(kv: KV | null, key: string): Promise<Entry<CacheableDataset> | null> {
  if (!kv) return null;
  try {
    const raw = await kv.get(key, "text");
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isEntry(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function coolingDown(state: IsolateState, kv: KV | null, key: string): Promise<boolean> {
  if (Date.now() < state.cooldownUntil) return true;
  if (!kv) return false;
  const until = Number((await kv.get(key, "text").catch(() => null)) ?? 0);
  if (until > Date.now()) {
    state.cooldownUntil = until;
    return true;
  }
  return false;
}

function refresh(
  state: IsolateState,
  loader: () => Promise<CacheableDataset>,
  kv: KV | null,
  k: ReturnType<typeof keys>,
): Promise<Entry<CacheableDataset>> {
  if (state.inflight) return state.inflight;
  const started = Date.now();
  state.inflight = (async () => {
    try {
      const data = await loader();
      const entry: Entry<CacheableDataset> = { v: 2, storedAt: Date.now(), data };
      state.memory = entry;
      state.cooldownUntil = 0;
      if (kv) {
        await Promise.all([
          kv.put(k.data, JSON.stringify(entry), { expirationTtl: KEEP_SECONDS }),
          kv.delete(k.cooldown),
        ]).catch(() => console.warn("[players] KV write failed; serving from memory"));
      }
      console.log(`[players] refreshed from Google Sheets in ${Date.now() - started}ms (${data.players.length} players)`);
      return entry;
    } catch (error) {
      const code = error instanceof SheetsError ? error.code : "unknown";
      const status = error instanceof SheetsError && error.status ? ` (${error.status})` : "";
      const wait =
        error instanceof SheetsError && error.retryAfter !== undefined
          ? Math.max(error.retryAfter, 5)
          : code === "rate_limited"
            ? DEFAULT_COOLDOWN_SECONDS.rate_limited
            : DEFAULT_COOLDOWN_SECONDS.other;
      state.cooldownUntil = Date.now() + wait * 1000;
      if (kv) {
        await kv
          .put(k.cooldown, String(state.cooldownUntil), { expirationTtl: Math.max(LOCK_SECONDS, wait) })
          .catch(() => undefined);
      }
      console.error(`[players] Google Sheets refresh failed: ${code}${status}; pausing refreshes for ${wait}s`);
      throw error;
    } finally {
      if (kv) await kv.delete(k.lock).catch(() => undefined);
    }
  })().finally(() => {
    state.inflight = null;
  });
  return state.inflight;
}

export interface CachedDataset<T extends CacheableDataset = PlayerDataset> {
  data: T;
  /** true when the copy is older than the TTL (being refreshed, or Google unavailable). */
  stale: boolean;
}

/**
 * Returns the dataset with as few Google calls as possible.
 * Throws only when there is no cached copy at all and Google cannot be reached.
 */
export async function getCachedDataset<T extends CacheableDataset = PlayerDataset>(
  loader: () => Promise<T>,
  ttlSeconds: number,
  /** Identifies the data source (spreadsheet + tab); changing it starts a fresh cache. */
  source: string,
  /** KV key prefix and isolate slot; one per tournament dataset. */
  namespace: string = FPL_NAMESPACE,
): Promise<CachedDataset<T>> {
  const ttl = ttlSeconds * 1000;
  const state = slot(namespace, source);
  const k = keys(namespace, source);
  const isFresh = (e: Entry<CacheableDataset> | null) => !!e && Date.now() - e.storedAt < ttl;
  const result = (e: Entry<CacheableDataset>, stale: boolean): CachedDataset<T> => ({ data: e.data as T, stale });

  if (isFresh(state.memory)) return result(state.memory!, false);

  const { kv, waitUntil } = cf();
  const shared = await readShared(kv, k.data);
  if (shared && (!state.memory || shared.storedAt > state.memory.storedAt)) state.memory = shared;
  if (isFresh(state.memory)) return result(state.memory!, false);

  if (state.memory) {
    // Stale: answer now, refresh once in the background.
    if (!state.inflight && !(await coolingDown(state, kv, k.cooldown))) {
      const locked = kv ? await kv.get(k.lock, "text").catch(() => null) : null;
      if (!locked) {
        const job = (async () => {
          if (kv) await kv.put(k.lock, "1", { expirationTtl: LOCK_SECONDS }).catch(() => undefined);
          await refresh(state, loader, kv, k);
        })().catch(() => undefined);
        if (waitUntil) waitUntil(job);
      }
    }
    return result(state.memory, true);
  }

  // Nothing cached anywhere: callers wait for a single shared refresh.
  if (!state.inflight && (await coolingDown(state, kv, k.cooldown))) {
    throw new SheetsError("rate_limited", "Refresh paused after a recent Google error");
  }
  return result(await refresh(state, loader, kv, k), false);
}
