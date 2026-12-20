import "server-only";
import { failureTtlSeconds, fetchPlayerPhoto, isTransientFailure, type PhotoResult } from "@/lib/photo-fetch";
import type { PhotoSource } from "@/types/player";

/*
 * Secure photo proxy shared by every tournament: /api/…/photos/<player key>?w=<width>
 * - Serves only photos referenced in that tournament's sheet for a known player key; never an arbitrary Drive file.
 * - The browser never sees Drive URLs, file IDs, tokens or credentials.
 * - Responses are image bytes verified as JPEG, PNG or WebP.
 * - Photos and permanent failures (deleted, not shared) are cached in the Cloudflare edge cache, shared by
 *   all Worker instances in a location; concurrent requests for the same photo share one Google fetch.
 * - Temporary Google trouble (timeout, network, rate limit) is retried once, then answered 503 no-store:
 *   it is never cached as "no photo", so the next view asks again.
 * - Disabled (404, no Google calls) unless PLAYER_PHOTOS=on.
 */

const WIDTHS = [240, 480, 960] as const; // few variants = few Google fetches per photo
const SUCCESS_CACHE = "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800";

type EdgeCache = { match(req: Request): Promise<Response | undefined>; put(req: Request, res: Response): Promise<void> };
const edgeCache = (): EdgeCache | null => (globalThis as { caches?: { default?: EdgeCache } }).caches?.default ?? null;

const inflight: Map<string, Promise<PhotoResult>> = ((globalThis as unknown as {
  __fplPhotoInflight?: Map<string, Promise<PhotoResult>>;
}).__fplPhotoInflight ??= new Map());

const pickWidth = (raw: string | null): number => WIDTHS.find((w) => w >= Number(raw)) ?? 960;

const notFound = (cacheSeconds = 0) =>
  new Response(null, { status: 404, headers: { "Cache-Control": cacheSeconds ? `public, max-age=${cacheSeconds}` : "no-store" } });

/** "unavailable" = the player list could not be read (503); null = no such player or no photo (404). */
export type PhotoLookup = PhotoSource | null | "unavailable";

export async function servePlayerPhoto(
  request: Request,
  key: string,
  /** URL path of the route without the key, e.g. "/api/photos" (also the edge-cache and in-flight namespace). */
  routePath: string,
  lookup: (key: string) => Promise<PhotoLookup>,
): Promise<Response> {
  if (process.env.PLAYER_PHOTOS !== "on") return notFound();
  if (!/^[0-9a-f]{8}$/.test(key)) return notFound();

  const width = pickWidth(new URL(request.url).searchParams.get("w"));
  const cacheKey = new Request(new URL(`${routePath}/${key}?w=${width}`, request.url).toString());
  const cache = edgeCache();
  const hit = await cache?.match(cacheKey).catch(() => undefined);
  if (hit) return hit;

  const source = await lookup(key);
  if (source === "unavailable") return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  if (!source) return notFound(3600);

  const flightKey = `${routePath}:${key}:${width}`;
  let job = inflight.get(flightKey);
  if (!job) {
    job = fetchWithRetry(source, width).finally(() => inflight.delete(flightKey));
    inflight.set(flightKey, job);
  }
  const result = await job;

  if (!result.ok && isTransientFailure(result.reason)) {
    console.warn(`[photos] ${routePath}/${key} temporarily unavailable: ${result.reason}`);
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "5" } });
  }
  if (!result.ok) {
    console.warn(`[photos] ${routePath}/${key} unavailable: ${result.reason}`);
    const ttl = failureTtlSeconds(result.reason);
    // Next.js forces no-store on 404s it returns, so remember the miss at the edge explicitly.
    if (cache) await cache.put(cacheKey, notFound(ttl)).catch(() => undefined);
    return notFound(ttl);
  }

  const response = new Response(result.body.slice(0), {
    headers: {
      "Content-Type": result.contentType,
      "Content-Length": String(result.body.byteLength),
      "Cache-Control": SUCCESS_CACHE,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
  if (cache) await cache.put(cacheKey, response.clone()).catch(() => undefined);
  return response;
}

/** One retry after a short pause for temporary failures; any unexpected error counts as temporary. */
async function fetchWithRetry(source: PhotoSource, width: number): Promise<PhotoResult> {
  const attempt = (): Promise<PhotoResult> =>
    fetchPlayerPhoto(source, width).catch((): PhotoResult => ({ ok: false, reason: "upstream_error" }));
  const first = await attempt();
  if (first.ok || !isTransientFailure(first.reason)) return first;
  await new Promise((resolve) => setTimeout(resolve, 800));
  return attempt();
}
