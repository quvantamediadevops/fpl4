/**
 * VICTORY CUP – SEASON 2 (FERTILIZER). A new tournament, separate from the FPL Season 4 site data.
 * Players come from the Victory Cup sheet (VICTORY_CUP_GOOGLE_SHEET_* settings), never from the FPL registrations.
 */
export const victoryCup = {
  name: "VICTORY CUP",
  season: "SEASON 2",
  location: "FERTILIZER",
  title: "Victory Cup – Season 2",
  totalPlayers: 104,
  totalTeams: 8,
  /** Official logo under /public once supplied; until then the text crest (VictoryCrest) is used. */
  logo: null as string | null,
} as const;
