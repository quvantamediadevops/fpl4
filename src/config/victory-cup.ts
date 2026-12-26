/**
 * VICTORY CUP – CRICKET TOURNAMENT (Season 2, Fertilizer). Single source of truth for the tournament's
 * identity, size and auction rules. Players come only from the Victory Cup sheet
 * (VICTORY_CUP_GOOGLE_SHEET_* settings); teams, owners and icon players are in src/config/tournament.ts.
 */
export const victoryCup = {
  name: "VICTORY CUP",
  subtitle: "CRICKET TOURNAMENT",
  season: "SEASON 2",
  location: "FERTILIZER",
  title: "Victory Cup – Season 2",
  /** Auction-eligible players (the icon players are extra and never enter the auction pool). */
  totalPlayers: 104,
  totalTeams: 8,
  /** One pre-assigned icon player per team. */
  iconPlayers: 8,
  /** Squad per team: 1 icon + 13 auction purchases. */
  squadSize: 14,
  /** Official logo under /public once supplied; until then the crest (VictoryCrest) is used. */
  logo: null as string | null,
} as const;

/**
 * Auction rules. They are written into the database (auction_settings) when the Victory Cup pool is
 * loaded and every screen reads them from there; the server re-checks every bid and sale against the
 * database values inside the same transaction.
 *
 * Bids: ₹100 base, then +₹50 up to ₹500 (100 → 150 → … → 450 → 500), then +₹100 (600, 700, …).
 * A team may bid at most its remaining budget minus ₹100 for each other open slot, so every team can
 * always complete 13 purchases.
 */
export const victoryCupRules = {
  teamBudget: 4500,
  playersPerTeam: 13,
  minimumBid: 100,
  /** No separate cap: the budget and the reserve for open slots decide the highest possible bid. */
  maximumBid: 4500,
  bidIncrementSmall: 50,
  bidIncrementLarge: 100,
  bidIncrementThreshold: 500,
} as const;

/** Stored in auction_settings.tournament so the data's tournament is always identifiable. */
export const TOURNAMENT_ID = "victory-cup-season-2";
