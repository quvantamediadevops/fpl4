import { servePlayerPhoto } from "@/lib/photo-route";
import { findPlayer, getPlayerDirectory } from "@/lib/players";

/** FPL Season 4 registration photos: /api/photos/<player key>?w=<width> (rules in lib/photo-route). */
export async function GET(request: Request, ctx: RouteContext<"/api/photos/[key]">) {
  const { key } = await ctx.params;
  return servePlayerPhoto(request, key, "/api/photos", async (k) => {
    const directory = await getPlayerDirectory();
    if (!directory.ok) return "unavailable";
    return findPlayer(directory.data, k)?.photoSource ?? null;
  });
}
