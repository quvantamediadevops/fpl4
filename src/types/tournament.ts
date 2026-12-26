export interface Team {
  /** Display order, 1-based. */
  number: number;
  slug: string;
  name: string;
  /** Short name for tight spaces (e.g. "MTCT"). */
  short: string;
  owner: string;
  coOwner?: string;
  /** The team's icon player: pre-assigned before the auction, outside the auction budget. */
  icon: string;
  /** Short text mark shown when no logo image is supplied. */
  monogram: string;
  /** Official logo under /public, e.g. /victory-cup/teams/star-xi.jpeg (the monogram is shown if missing or it fails to load). */
  logo?: string;
  /** The icon player's photo under /public, e.g. /icons/msct.webp (a crown is shown if missing or it fails to load). */
  iconPhoto?: string;
}

export type MatchStatus = "SCHEDULED" | "LIVE" | "COMPLETED" | "POSTPONED" | "CANCELLED";

export interface Fixture {
  matchNumber: number;
  teamA: string;
  teamB: string;
  /** ISO date, e.g. 2026-12-14 */
  date: string;
  /** 24h local time, e.g. 09:30 */
  time?: string;
  venue?: string;
  status: MatchStatus;
}

export interface InningsScore {
  team: string;
  runs: number;
  wickets: number;
  overs: string;
}

export interface MatchResult {
  matchNumber: number;
  date: string;
  innings: [InningsScore, InningsScore];
  winner?: string;
  summary: string;
  playerOfTheMatch?: string;
}

export interface Contact {
  name: string;
  /** Digits exactly as published on the official poster. */
  phone: string;
}

/** Official tournament details. Anything not announced yet is null (or empty) and the site shows "to be announced". */
export interface TournamentDetails {
  name: string;
  subtitle: string;
  season: string;
  venue: { ground: string; area: string; township: string; sector: string } | null;
  /** ISO dates (YYYY-MM-DD) and 24h times, interpreted in India Standard Time. */
  auction: { date: string | null; time: string | null; budget: number };
  matchStart: string | null;
  deadlines: { team: string; player: string } | null;
  prizes: { winner: number; runnerUp: number } | null;
  fees: { franchise: number; iconPlayer: number; player: number } | null;
  contacts: Contact[];
}
