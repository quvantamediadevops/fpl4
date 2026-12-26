import type { AuctionPlayerStatus, AuctionRules, AuctionStatus } from "./rules";
import type { PhotoFraming } from "../config/victory-cup-photo-framing";
import type { PlayerRole } from "../types/player";
import type { ResetBackupInfo, ResetEnvironment, ResetOutcome } from "./reset";

/** Everything a screen needs, built by the server from D1. Public: no admin data. */
export interface AuctionSnapshot {
  version: number;
  status: AuctionStatus;
  /** Tournament the loaded pool belongs to (e.g. "victory-cup-season-2"). */
  tournament: string;
  rules: AuctionRules;
  teams: AuctionTeamView[];
  players: AuctionPlayerView[];
  currentPlayerId: string | null;
  /** Live bidding on the player on screen. */
  bidding: AuctionBidding;
  /** Latest live sales, newest first. */
  recent: AuctionSaleView[];
  /** Latest sold / unsold / correction announcements, newest first. */
  activity: AuctionEventView[];
  /** Latest presenter-relevant event, so screens can animate exactly once per event. */
  lastEvent: AuctionEventView | null;
  counts: {
    pool: number;
    sold: number;
    available: number;
    unsold: number;
    spent: number;
    combinedRemaining: number;
    filledSlots: number;
    totalSlots: number;
    /** Pre-assigned icon players (one per team, never auctioned). */
    icons: number;
    /** Icons plus auction purchases. */
    squadMembers: number;
    /** Teams × (purchases per team + 1 icon). */
    squadCapacity: number;
  };
  updatedAt: string;
  /** Number of completed HARD RESETs; changes when the auction is reset so screens drop stale state. */
  resetEpoch: number;
}

export interface AuctionTeamView {
  id: string;
  name: string;
  /** Short display name for tight spaces (e.g. "MTCT"). */
  short: string;
  monogram: string;
  logo: string;
  owner: string;
  coOwner: string | null;
  initialBudget: number;
  spent: number;
  remaining: number;
  purchased: number;
  slotsLeft: number;
  reserve: number;
  maxNextPrice: number;
  /** Pre-assigned icon player (not a registration; never part of the auction). */
  icon: { name: string } | null;
  /** Auction purchases, in purchase order. */
  players: { playerId: string; name: string; role: PlayerRole | null; price: number; photo: string | null; framing?: PhotoFraming }[];
}

export interface AuctionPlayerView {
  id: string;
  name: string;
  role: PlayerRole | null;
  photo: string | null;
  /** Face-aware framing of the photo (same as the player introduction); absent = default framing. */
  framing?: PhotoFraming;
  /** Opening bid for this player. */
  basePrice: number;
  status: AuctionPlayerStatus;
  teamId: string | null;
  price: number | null;
  unsoldCount: number;
  order: number;
}

export interface AuctionBidView {
  bidId: string;
  teamId: string;
  amount: number;
  at: string;
}

export interface AuctionBidding {
  /** Lot of the player on screen (a new lot each time a player is selected); null when none. */
  lotId: string | null;
  /** Lots opened so far in this auction (the auction sequence number of the current lot). */
  lotNumber: number;
  playerId: string | null;
  /** True while the player on screen can receive bids. */
  open: boolean;
  /** Highest live bid on the current lot. */
  highest: AuctionBidView | null;
  /** The next valid bid (the base price before the first bid); null when bidding is closed. */
  nextAmount: number | null;
  /** Live bids on the current lot, newest (highest) first. */
  bids: AuctionBidView[];
}

export interface AuctionSaleView {
  saleId: string;
  playerId: string;
  teamId: string;
  price: number;
  at: string;
}

export interface AuctionEventView {
  id: number;
  type:
    | "PLAYER_SELECTED"
    | "PLAYER_SOLD"
    | "PLAYER_UNSOLD"
    | "SALE_REVERSED"
    | "SALE_CORRECTED"
    | "PLAYER_REOPENED"
    | "AUCTION_STARTED"
    | "AUCTION_PAUSED"
    | "AUCTION_RESUMED"
    | "AUCTION_COMPLETED"
    | "POOL_LOADED";
  playerId: string | null;
  teamId: string | null;
  amount: number | null;
  at: string;
}

export type CorrectionKind = "CHANGE_PRICE" | "CHANGE_TEAM" | "CHANGE_PRICE_TEAM" | "UNDO_SALE" | "REOPEN_PLAYER";

export interface AuctionCorrectionView {
  id: string;
  action: CorrectionKind;
  playerId: string;
  originalSaleId: string | null;
  replacementSaleId: string | null;
  fromTeamId: string | null;
  toTeamId: string | null;
  fromPrice: number | null;
  toPrice: number | null;
  reason: string;
  adminId: string;
  at: string;
}

/** Admin-only detail: full audit log, every sale (including reversed ones), every correction and every bid. */
export interface AuctionAdminDetail {
  events: (AuctionEventView & { adminId: string; metadata: Record<string, unknown> | null })[];
  sales: (AuctionSaleView & { adminId: string; lotNumber: number | null; reversedAt: string | null; reversedBy: string | null; reversalReason: string | null })[];
  corrections: AuctionCorrectionView[];
  bids: (AuctionBidView & { playerId: string; lotId: string; adminId: string; method: BidMethod; retractedAt: string | null; retractedBy: string | null })[];
}

/** LADDER: the next step, one click. MANUAL: an amount the auctioneer typed (may skip ladder steps). */
export type BidMethod = "LADDER" | "MANUAL";

export type AuctionCommand =
  | { type: "loadPool"; pool: PoolInput }
  | { type: "start" }
  | { type: "pause" }
  | { type: "resume" }
  /** Normal completion needs every player sold and every squad full; `force` (super-admin, with a reason) closes early. */
  | { type: "complete"; force?: boolean; reason?: string }
  /** Put a player on screen and open bidding (a new lot). Refused while the current player has live bids. */
  | { type: "select"; playerId: string }
  /** Bid the next ladder step for a team; `amount` is what the operator saw and must still be the next step. */
  | { type: "bid"; playerId: string; teamId: string; amount: number; idempotencyKey: string }
  /** Bid a typed amount: any ladder step from the next bid up to the team's maximum, while the highest bid is still `expectedHighest`. */
  | { type: "manualBid"; playerId: string; teamId: string; amount: number; expectedHighest: number | null; idempotencyKey: string }
  /** Retract the latest bid (a mistaken click). Only the highest live bid can be retracted. */
  | { type: "undoBid"; bidId: string }
  /** Sell to the highest bidder at the highest bid (both are re-checked by the server). */
  | { type: "sell"; playerId: string; teamId: string; price: number; idempotencyKey: string }
  /** Only when nobody has bid. */
  | { type: "unsold"; playerId: string }
  /** Replace a live sale with a corrected team and/or price (atomic: reverse + new sale). */
  | { type: "correct"; saleId: string; teamId: string; price: number; reason: string; idempotencyKey: string }
  /** Reverse a live sale; the player becomes UNSOLD and can be sold again later. */
  | { type: "undo"; saleId: string; reason: string; idempotencyKey: string }
  /** Return an UNSOLD player to AVAILABLE. */
  | { type: "reopen"; playerId: string; reason: string; idempotencyKey: string };

/** Built on the server from the tournament config and the Victory Cup sheet; never from a request body. */
export interface PoolInput {
  tournament: string;
  rules: AuctionRules;
  teams: { id: string; name: string; order: number }[];
  icons: { teamId: string; name: string }[];
  players: { id: string; key: string; name: string; role: PlayerRole | null; order: number }[];
}

export type CommandResult =
  | { ok: true; snapshot: AuctionSnapshot; saleId?: string; bidId?: string; duplicate?: boolean; reset?: ResetOutcome }
  | { ok: false; code: string; message: string; snapshot?: AuctionSnapshot; backup?: ResetBackupInfo };

/** HARD RESET request (dedicated endpoint only; never part of AuctionCommand). */
export interface ResetRequest {
  requestId: string;
  phrase: string;
  acknowledged: boolean;
  environment: ResetEnvironment;
}
