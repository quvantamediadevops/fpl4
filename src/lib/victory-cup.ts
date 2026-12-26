import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import type { PresentationPlayer } from "@/components/presentation/types";
import { VICTORY_PHOTO_FRAMING } from "@/config/victory-cup-photo-framing";
import { getVictoryCupSheetsConfig } from "@/lib/env";
import { SheetsError, fetchVictoryCupColumns } from "@/lib/google-sheets";
import { getCachedDataset } from "@/lib/player-cache";
import { stableHash } from "@/lib/utils";
import { buildVictoryDataset, testFixtureSize, victoryTestFixture, type VictoryDataset, type VictoryPlayerRecord } from "@/lib/victory-cup-data";
import type { PlayerStats, PublicPlayer } from "@/types/player";

/** KV prefix and isolate slot for Victory Cup – Season 2 players (separate from FPL Season 4). */
const NAMESPACE = "vc:s2:players";

export type VictoryDirectoryResult =
  | { ok: true; data: VictoryDataset; stale: boolean; /** placeholder players for local testing */ test: boolean }
  | { ok: false; reason: "not_configured" | "unavailable" };

/** Single entry point for Victory Cup player data. Deduplicated per request; cached across requests. */
export const getVictoryCupDirectory = cache(async (host?: string | null): Promise<VictoryDirectoryResult> => {
  await connection();
  const fixture = testFixtureSize(process.env.VICTORY_CUP_TEST_FIXTURE, host);
  if (fixture) return { ok: true, data: victoryTestFixture(fixture), stale: false, test: true };

  const config = getVictoryCupSheetsConfig();
  if (!config) return { ok: false, reason: "not_configured" };
  try {
    const { first, last, from, to } = config.range;
    const source = stableHash(`vc2|${config.spreadsheetId}|${config.sheetGid ?? config.sheetName}|${from}${first}:${to}${last ?? ""}`);
    const { data, stale } = await getCachedDataset(async () => buildVictoryDataset(await fetchVictoryCupColumns(config)), config.cacheSeconds, source, NAMESPACE);
    return { ok: true, data, stale, test: false };
  } catch (error) {
    const code = error instanceof SheetsError ? error.code : "unknown";
    console.error(`[victory-cup] no cached player data available (${code}); showing the unavailable state`);
    return { ok: false, reason: "unavailable" };
  }
});

/** The only shape sent to the browser: name, role, photo path, team, photo framing. */
export function toPresentationPlayer(player: VictoryPlayerRecord): PresentationPlayer {
  const photo = process.env.PLAYER_PHOTOS === "on" && player.photoSource ? `/api/victory-cup/photos/${player.key}` : null;
  const framing = photo ? VICTORY_PHOTO_FRAMING[player.key] : undefined;
  return {
    id: player.id,
    name: player.name,
    role: player.role,
    photo,
    team: player.team,
    ...(framing ? { framing } : {}),
  };
}

/** Same-origin photo path, or null when photos are off or the player supplied none. */
function photoPath(player: VictoryPlayerRecord): string | null {
  return process.env.PLAYER_PHOTOS === "on" && player.photoSource ? `/api/victory-cup/photos/${player.key}` : null;
}

/** Player pages: strips server-only fields (photo source, team) for the browser. */
export function toPublicPlayer(player: VictoryPlayerRecord): PublicPlayer {
  const photo = photoPath(player);
  const framing = photo ? VICTORY_PHOTO_FRAMING[player.key] : undefined;
  return { id: player.id, number: player.number, name: player.name, role: player.role, photo, ...(framing ? { framing } : {}) };
}

export function playerStats(dataset: VictoryDataset): PlayerStats {
  const { total, byRole, noRole } = dataset.stats;
  return {
    total,
    batsmen: byRole.BATSMAN,
    bowlers: byRole.BOWLER,
    allRounders: byRole["ALL-ROUNDER"],
    wicketKeepers: byRole["WICKET-KEEPER"],
    unassigned: noRole,
  };
}

/** Finds a player by full id or by its key (the id's last segment), so old links keep working. */
export function findPlayer(dataset: VictoryDataset, idOrKey: string): VictoryPlayerRecord | undefined {
  const key = idOrKey.slice(idOrKey.lastIndexOf("-") + 1).toLowerCase();
  return dataset.players.find((p) => p.id === idOrKey) ?? dataset.players.find((p) => p.key === key);
}
