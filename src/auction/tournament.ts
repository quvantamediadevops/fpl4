import { TOURNAMENT_ID } from "../config/victory-cup";
import type { AuctionSnapshot } from "./types";

/**
 * True while the auction database still holds another tournament's auction (FPL Season 4): public
 * screens show the pre-auction view until a super admin resets it and loads the Victory Cup pool.
 */
export function holdsOtherTournament(s: Pick<AuctionSnapshot, "tournament" | "status" | "counts">): boolean {
  return s.tournament !== TOURNAMENT_ID && (s.counts.pool > 0 || s.status !== "NOT_STARTED");
}
