import { parsePhotoSource, photoIdentity } from "@/lib/google-drive";
import { normalizeName, slugify, stableHash } from "@/lib/utils";
import type { PhotoSource } from "@/types/player";

/*
 * Victory Cup – Season 2 player data, independent of the FPL Season 4 registrations.
 * Pure functions (no network, no server-only imports) so the validation script and tests use the same rules.
 */

export const VICTORY_ROLES = ["BATSMAN", "BOWLER", "ALL-ROUNDER", "WICKET-KEEPER"] as const;
export type VictoryRole = (typeof VICTORY_ROLES)[number];

// Only unambiguous spellings are accepted; anything else is "role not listed", never a guess.
const ROLE_ALIASES: Record<string, VictoryRole> = {
  BATSMAN: "BATSMAN",
  BATSMEN: "BATSMAN",
  BATSWOMAN: "BATSMAN",
  BATTER: "BATSMAN",
  BATTING: "BATSMAN",
  BOWLER: "BOWLER",
  BOWLING: "BOWLER",
  ALLROUNDER: "ALL-ROUNDER",
  ALLROUNDERS: "ALL-ROUNDER",
  WICKETKEEPER: "WICKET-KEEPER",
  WICKETKEEPERS: "WICKET-KEEPER",
  KEEPER: "WICKET-KEEPER",
  WK: "WICKET-KEEPER",
};

export function normalizeVictoryRole(raw: string | undefined): VictoryRole | null {
  return ROLE_ALIASES[(raw ?? "").toUpperCase().replace(/[^A-Z]/g, "")] ?? null;
}

export function normalizeTeam(raw: string | undefined): string | null {
  const team = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  return /[\p{L}\p{N}]/u.test(team) ? team.toUpperCase() : null;
}

/** Server-side record; `photoSource` never leaves the server. */
export interface VictoryPlayerRecord {
  id: string;
  /** Stable key used by the photo route (8 hex characters). */
  key: string;
  /** Position in the presentation, 1-based (sheet order by serial number). */
  number: number;
  /** Serial number from column A; null when missing or not a whole number. */
  serial: number | null;
  name: string;
  role: VictoryRole | null;
  team: string | null;
  photoSource: PhotoSource | null;
}

export interface VictoryStats {
  total: number;
  byRole: Record<VictoryRole, number>;
  noRole: number;
  withPhoto: number;
  teams: string[];
}

export interface VictoryIssues {
  skippedNoName: number;
  mergedDuplicates: number;
  /** Players whose serial number is missing or not a whole number ≥ 1. */
  badSerials: number;
  /** Serial numbers used by more than one player. */
  duplicateSerials: number[];
  /** Distinct role cells that are not a recognised role (shown to the organiser, capped). */
  unrecognisedRoles: string[];
}

export interface VictoryDataset {
  players: VictoryPlayerRecord[];
  stats: VictoryStats;
  issues: VictoryIssues;
  fetchedAt: string;
}

function statsOf(players: VictoryPlayerRecord[]): VictoryStats {
  const byRole = Object.fromEntries(VICTORY_ROLES.map((r) => [r, 0])) as Record<VictoryRole, number>;
  let noRole = 0;
  for (const p of players) {
    if (p.role) byRole[p.role]++;
    else noRole++;
  }
  const teams = [...new Set(players.map((p) => p.team).filter((t): t is string => !!t))].sort();
  return { total: players.length, byRole, noRole, withPhoto: players.filter((p) => p.photoSource).length, teams };
}

/** Rows (sheet row 2 onwards) → players. Same rules as the FPL registrations: identical rows merge, namesakes stay separate. */
/** One cell per player row (the row under the header first). Photo, team and serial columns are optional. */
export interface VictoryColumns {
  names: string[];
  photos: string[];
  roles: string[];
  teams?: string[];
  serials?: string[];
}

export function buildVictoryDataset(columns: VictoryColumns): VictoryDataset {
  const rowCount = Math.max(columns.names.length, columns.photos.length, columns.roles.length, columns.teams?.length ?? 0, columns.serials?.length ?? 0);
  const seen = new Set<string>();
  const usedKeys = new Set<string>();
  const players: VictoryPlayerRecord[] = [];
  const issues: VictoryIssues = { skippedNoName: 0, mergedDuplicates: 0, badSerials: 0, duplicateSerials: [], unrecognisedRoles: [] };

  for (let i = 0; i < rowCount; i++) {
    const rawName = columns.names[i] ?? "";
    const rawPhoto = (columns.photos[i] ?? "").trim();
    const rawRole = (columns.roles[i] ?? "").trim();
    const rawTeam = (columns.teams?.[i] ?? "").trim();
    const rawSerial = (columns.serials?.[i] ?? "").trim();
    if (!rawName.trim() && !rawPhoto && !rawRole && !rawTeam) continue; // empty row (a serial number alone is a blank slot)

    const name = normalizeName(rawName);
    if (!name) {
      issues.skippedNoName++;
      continue;
    }
    const photoSource = rawPhoto ? parsePhotoSource(rawPhoto) : null;
    const role = normalizeVictoryRole(rawRole);
    if (!role && rawRole && issues.unrecognisedRoles.length < 20 && !issues.unrecognisedRoles.includes(rawRole)) issues.unrecognisedRoles.push(rawRole);

    const dedupeKey = `${name.toLowerCase()}|${photoIdentity(photoSource)}`;
    if (seen.has(dedupeKey)) {
      issues.mergedDuplicates++;
      continue;
    }
    seen.add(dedupeKey);

    const sheetRow = i + 2;
    const identity = `vc2|${photoIdentity(photoSource) || `row:${sheetRow}|${name.toLowerCase()}`}`;
    let key = stableHash(identity);
    if (usedKeys.has(key)) key = stableHash(`${identity}|${sheetRow}`);
    usedKeys.add(key);

    const serial = /^\d{1,4}$/.test(rawSerial) && Number(rawSerial) >= 1 ? Number(rawSerial) : null;
    players.push({
      id: `${slugify(name)}-${key}`,
      key,
      number: players.length + 1,
      serial,
      name,
      role,
      team: normalizeTeam(rawTeam),
      photoSource,
    });
  }
  // Present in serial-number order when the sheet has serial numbers (players without one keep sheet order, after them).
  if (columns.serials) {
    issues.badSerials = players.filter((p) => p.serial === null).length;
    const counts = new Map<number, number>();
    for (const p of players) if (p.serial !== null) counts.set(p.serial, (counts.get(p.serial) ?? 0) + 1);
    issues.duplicateSerials = [...counts].filter(([, n]) => n > 1).map(([s]) => s).sort((a, b) => a - b);
    players.sort((a, b) => (a.serial ?? Infinity) - (b.serial ?? Infinity) || a.number - b.number);
    players.forEach((p, i) => (p.number = i + 1));
  }
  return { players, stats: statsOf(players), issues, fetchedAt: new Date().toISOString() };
}

/**
 * LOCAL TESTING ONLY: clearly labelled placeholder players ("Test Player 001" …), no photos, no teams.
 * Served only when VICTORY_CUP_TEST_FIXTURE is set AND the request comes from localhost.
 */
export function victoryTestFixture(count: number): VictoryDataset {
  const players: VictoryPlayerRecord[] = Array.from({ length: count }, (_, i) => {
    const n = String(i + 1).padStart(3, "0");
    const key = stableHash(`vc2-test|${n}`);
    return {
      id: `test-player-${n}-${key}`,
      key,
      number: i + 1,
      serial: i + 1,
      name: `Test Player ${n}`,
      role: VICTORY_ROLES[i % VICTORY_ROLES.length]!,
      team: null,
      photoSource: null,
    };
  });
  return {
    players,
    stats: statsOf(players),
    issues: { skippedNoName: 0, mergedDuplicates: 0, badSerials: 0, duplicateSerials: [], unrecognisedRoles: [] },
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * LOCAL TESTING ONLY: VICTORY_CUP_TEST_FIXTURE=<n> serves n placeholders, and only for requests to
 * localhost. Production never sets it, and every other host gets 0 (the real sheet).
 */
export function testFixtureSize(setting: string | undefined, host: string | null | undefined): number {
  const n = Number(setting);
  if (!Number.isInteger(n) || n < 1 || n > 500) return 0;
  const hostname = (host ?? "").replace(/:\d+$/, "").toLowerCase();
  return hostname === "localhost" || hostname === "127.0.0.1" ? n : 0;
}

export interface ValidationReport {
  errors: string[];
  warnings: string[];
}

/** Checks a Victory Cup dataset before the presentation is used. FPL data is passed in only to detect reuse. */
export function validateVictoryDataset(
  data: VictoryDataset,
  {
    expectedPlayers,
    maxTeams,
    fplPhotoIds = new Set<string>(),
    fplNames = new Set<string>(),
  }: { expectedPlayers: number; maxTeams: number; fplPhotoIds?: Set<string>; fplNames?: Set<string> },
): ValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { players, stats, issues } = data;

  if (players.length !== expectedPlayers) errors.push(`${players.length} players found; expected exactly ${expectedPlayers}.`);
  const ids = new Set(players.map((p) => p.id));
  if (ids.size !== players.length) errors.push(`${players.length - ids.size} duplicate player IDs.`);
  if (new Set(players.map((p) => p.key)).size !== players.length) errors.push("Duplicate player keys.");
  if (issues.skippedNoName) errors.push(`${issues.skippedNoName} rows have no player name.`);
  if (issues.mergedDuplicates) warnings.push(`${issues.mergedDuplicates} duplicate rows (same name and photo submitted twice) were merged; each player is shown once.`);
  if (issues.badSerials) errors.push(`${issues.badSerials} players have a missing or invalid serial number (column A must be a whole number).`);
  if (issues.duplicateSerials.length) errors.push(`Serial numbers used more than once: ${issues.duplicateSerials.join(", ")}.`);
  if (stats.teams.length > maxTeams) errors.push(`${stats.teams.length} different team names; expected at most ${maxTeams}: ${stats.teams.join(", ")}.`);
  const unassigned = players.filter((p) => !p.team).length;
  if (stats.teams.length && unassigned) warnings.push(`${unassigned} players have no team although team names are in use.`);

  const reused = players.filter((p) => p.photoSource && fplPhotoIds.has(photoIdentity(p.photoSource)));
  if (reused.length) errors.push(`${reused.length} players use a photo file from the FPL Season 4 registrations (#${reused.map((p) => p.number).join(", #")}).`);
  const sameName = players.filter((p) => fplNames.has(p.name.toLowerCase()));
  if (sameName.length) warnings.push(`${sameName.length} players share a name with an FPL Season 4 registration (fine if they are the same people playing again).`);

  if (stats.noRole) errors.push(`${stats.noRole} players have no recognised role (Batsman, Bowler, All-Rounder or Wicket-Keeper).`);
  if (issues.unrecognisedRoles.length) errors.push(`Unrecognised role values: ${issues.unrecognisedRoles.map((r) => `"${r}"`).join(", ")}.`);
  const noPhoto = players.length - stats.withPhoto;
  if (noPhoto) warnings.push(`${noPhoto} players have no usable photo (initials placeholder shown).`);
  const names = new Map<string, number>();
  for (const p of players) names.set(p.name.toLowerCase(), (names.get(p.name.toLowerCase()) ?? 0) + 1);
  const repeated = [...names].filter(([, n]) => n > 1).length;
  if (repeated) warnings.push(`${repeated} names appear more than once with different photos (kept as separate players).`);
  return { errors, warnings };
}
