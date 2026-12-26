import "server-only";
import { teams } from "@/config/tournament";
import { TOURNAMENT_ID, victoryCupRules } from "@/config/victory-cup";
import { getVictoryCupDirectory } from "@/lib/victory-cup";
import type { PoolInput } from "./types";

export type PoolBuild = { ok: true; pool: PoolInput; registered: number } | { ok: false; message: string };

/**
 * Builds the Victory Cup auction pool on the server: the 104 auction players from the Victory Cup
 * sheet (existing Google Sheets integration), the official teams and their pre-assigned icon
 * players, and the auction rules from the tournament config. Nothing comes from the request.
 *
 * Icon players are additional people, never part of the 104: a registered player who shares an
 * icon's name is a different person and stays in the auction.
 */
export async function buildPool(host?: string | null): Promise<PoolBuild> {
  const directory = await getVictoryCupDirectory(host);
  if (!directory.ok) return { ok: false, message: "The Victory Cup player sheet could not be loaded. Try again in a moment." };

  const players = directory.data.players.map((p, i) => ({ id: p.id, key: p.key, name: p.name, role: p.role, order: i + 1 }));

  return {
    ok: true,
    registered: players.length,
    pool: {
      tournament: TOURNAMENT_ID,
      rules: { ...victoryCupRules },
      teams: teams.map((t) => ({ id: t.slug, name: t.name, order: t.number })),
      icons: teams.map((t) => ({ teamId: t.slug, name: t.icon })),
      players,
    },
  };
}
