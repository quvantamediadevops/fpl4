import { servePlayerPhoto } from "@/lib/photo-route";
import { getVictoryCupDirectory } from "@/lib/victory-cup";

/** Victory Cup – Season 2 player photos: /api/victory-cup/photos/<player key>?w=<width> (rules in lib/photo-route). */
export async function GET(request: Request, ctx: RouteContext<"/api/victory-cup/photos/[key]">) {
  const { key } = await ctx.params;
  return servePlayerPhoto(request, key, "/api/victory-cup/photos", async (k) => {
    const directory = await getVictoryCupDirectory();
    if (!directory.ok) return "unavailable";
    return directory.data.players.find((p) => p.key === k)?.photoSource ?? null;
  });
}
