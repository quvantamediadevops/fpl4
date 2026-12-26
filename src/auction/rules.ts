/*
 * Auction rules: pure functions, no imports, so they run unchanged in the
 * Durable Object, in route handlers, in the browser (for display only) and in
 * `node --test`. The server is always the authority; clients only preview.
 */

export const AUCTION_STATUSES = ["NOT_STARTED", "ACTIVE", "PAUSED", "COMPLETED"] as const;
export type AuctionStatus = (typeof AUCTION_STATUSES)[number];
export type AuctionPlayerStatus = "AVAILABLE" | "SOLD" | "UNSOLD";

export interface AuctionRules {
  teamBudget: number;
  /** Auction purchases per team. The pre-assigned icon is extra. */
  playersPerTeam: number;
  /** Base price: every player's opening bid, and the amount kept back for each open slot. */
  minimumBid: number;
  /** Highest price allowed for any player (a team's budget usually binds first). */
  maximumBid: number;
  /** Bid ladder: +bidIncrementSmall while the bid is below bidIncrementThreshold, then +bidIncrementLarge. */
  bidIncrementSmall: number;
  bidIncrementLarge: number;
  bidIncrementThreshold: number;
}

/** Rules a pool may be loaded with: positive whole amounts, a reachable threshold, and a budget that can fill every slot. */
export function validRules(r: AuctionRules): boolean {
  const whole = [r.teamBudget, r.playersPerTeam, r.minimumBid, r.maximumBid, r.bidIncrementSmall, r.bidIncrementLarge, r.bidIncrementThreshold];
  if (!whole.every((n) => Number.isSafeInteger(n) && n > 0)) return false;
  return (
    r.minimumBid <= r.maximumBid &&
    r.bidIncrementThreshold >= r.minimumBid &&
    (r.bidIncrementThreshold - r.minimumBid) % r.bidIncrementSmall === 0 &&
    r.playersPerTeam * r.minimumBid <= r.teamBudget
  );
}

/** The next valid bid: the base price first, then one ladder step above the current highest bid. */
export function nextBid(rules: AuctionRules, highest: number | null, basePrice: number = rules.minimumBid): number {
  if (highest === null) return basePrice;
  return highest + (highest < rules.bidIncrementThreshold ? rules.bidIncrementSmall : rules.bidIncrementLarge);
}

/** True when `price` is a step on the bid ladder (₹100, 150 … 500, 600, 700 … with the default rules). */
export function onLadder(rules: AuctionRules, price: number): boolean {
  if (!Number.isSafeInteger(price) || price < rules.minimumBid) return false;
  if (price <= rules.bidIncrementThreshold) return (price - rules.minimumBid) % rules.bidIncrementSmall === 0;
  return (price - rules.bidIncrementThreshold) % rules.bidIncrementLarge === 0;
}

/** Highest ladder step at or below `amount`; 0 when even the base price is out of reach. */
export function ladderFloor(rules: AuctionRules, amount: number): number {
  if (!Number.isFinite(amount) || amount < rules.minimumBid) return 0;
  if (amount <= rules.bidIncrementThreshold) return rules.minimumBid + Math.floor((amount - rules.minimumBid) / rules.bidIncrementSmall) * rules.bidIncrementSmall;
  return rules.bidIncrementThreshold + Math.floor((amount - rules.bidIncrementThreshold) / rules.bidIncrementLarge) * rules.bidIncrementLarge;
}

export interface TeamLedger {
  initialBudget: number;
  /** Sum of live (unreversed) sale prices. */
  spent: number;
  /** Number of live (unreversed) purchases. */
  purchased: number;
}

export interface TeamPosition {
  spent: number;
  remaining: number;
  purchased: number;
  slotsLeft: number;
  /** Money that must stay unspent so every open slot can still be filled at the minimum bid. */
  reserve: number;
  /** Highest bid the team may place or win with next (a ladder step); 0 when the team cannot buy. */
  maxNextPrice: number;
  canBuy: boolean;
}

/** Budget position of a team, derived only from its live sales. */
export function teamPosition(rules: AuctionRules, ledger: TeamLedger): TeamPosition {
  const remaining = ledger.initialBudget - ledger.spent;
  const slotsLeft = Math.max(0, rules.playersPerTeam - ledger.purchased);
  const reserve = slotsLeft * rules.minimumBid;
  // After this purchase, (slotsLeft - 1) slots still need the minimum bid each.
  const afterReserve = Math.max(0, slotsLeft - 1) * rules.minimumBid;
  const maxNextPrice = slotsLeft > 0 ? ladderFloor(rules, Math.min(rules.maximumBid, remaining - afterReserve)) : 0;
  const canBuy = slotsLeft > 0 && maxNextPrice >= rules.minimumBid;
  return { spent: ledger.spent, remaining, purchased: ledger.purchased, slotsLeft, reserve, maxNextPrice: canBuy ? maxNextPrice : 0, canBuy };
}

export type SaleRejection =
  | "AUCTION_NOT_ACTIVE"
  | "PLAYER_NOT_FOUND"
  | "PLAYER_NOT_SELECTED"
  | "PLAYER_ALREADY_SOLD"
  | "TEAM_NOT_FOUND"
  | "PRICE_NOT_WHOLE"
  | "PRICE_BELOW_MINIMUM"
  | "PRICE_ABOVE_MAXIMUM"
  | "PRICE_NOT_ON_LADDER"
  | "TEAM_FULL"
  | "INSUFFICIENT_BUDGET"
  | "RESERVE_VIOLATION"
  | "AUCTION_CLOSED"
  | "SALE_NOT_ACTIVE"
  | "NO_CHANGE"
  | "BIDDING_CLOSED"
  | "ALREADY_LEADING"
  | "BID_CHANGED"
  | "BID_TOO_LOW"
  | "NO_BIDS"
  | "NOT_HIGHEST_BID"
  | "BIDS_OPEN";

/** Highest live bid on the current player. */
export interface LeadingBid {
  teamId: string;
  amount: number;
}

export interface SaleCheckInput {
  rules: AuctionRules;
  status: AuctionStatus;
  currentPlayerId: string | null;
  /** Bidding is open on the current player (selected, not yet sold or marked unsold). */
  lotOpen: boolean;
  player: { id: string; status: AuctionPlayerStatus } | null;
  /** Highest live bid on the current player; a sale must match it exactly. */
  highest: LeadingBid | null;
  teamId: string;
  team: TeamLedger | null;
  price: number;
}

export interface BidCheckInput {
  rules: AuctionRules;
  status: AuctionStatus;
  currentPlayerId: string | null;
  lotOpen: boolean;
  player: { id: string; status: AuctionPlayerStatus; basePrice: number } | null;
  highest: LeadingBid | null;
  teamId: string;
  team: TeamLedger | null;
  /** The amount the operator saw on screen; must be exactly the next ladder step. */
  amount: number;
}

export interface ManualBidCheckInput extends BidCheckInput {
  /** The highest bid the operator saw when confirming (null: none yet). A manual bid is refused once the bidding has moved on. */
  expectedHighest: number | null;
}

/** Price and team-budget rules shared by new sales and corrections. */
export function checkPurchase(rules: AuctionRules, team: TeamLedger | null, price: number): SaleRejection | null {
  if (!team) return "TEAM_NOT_FOUND";
  if (!Number.isSafeInteger(price)) return "PRICE_NOT_WHOLE";
  if (price < rules.minimumBid) return "PRICE_BELOW_MINIMUM";
  if (price > rules.maximumBid) return "PRICE_ABOVE_MAXIMUM";
  if (!onLadder(rules, price)) return "PRICE_NOT_ON_LADDER";
  const pos = teamPosition(rules, team);
  if (pos.slotsLeft <= 0) return "TEAM_FULL";
  if (price > pos.remaining) return "INSUFFICIENT_BUDGET";
  if (price > pos.remaining - Math.max(0, pos.slotsLeft - 1) * rules.minimumBid) return "RESERVE_VIOLATION";
  return null;
}

/** Shared by bids, sales and unsold: the player must be on screen with bidding open. */
function checkLot(input: { status: AuctionStatus; currentPlayerId: string | null; lotOpen: boolean; player: { id: string; status: AuctionPlayerStatus } | null }): SaleRejection | null {
  if (input.status !== "ACTIVE") return "AUCTION_NOT_ACTIVE";
  if (!input.player) return "PLAYER_NOT_FOUND";
  if (input.player.status === "SOLD") return "PLAYER_ALREADY_SOLD";
  if (input.currentPlayerId !== input.player.id) return "PLAYER_NOT_SELECTED";
  if (!input.lotOpen) return "BIDDING_CLOSED";
  return null;
}

/** A bid is always exactly the next ladder step, by a team that is not already leading and can afford it. */
export function checkBid(input: BidCheckInput): SaleRejection | null {
  const lot = checkLot(input);
  if (lot) return lot;
  if (!input.team) return "TEAM_NOT_FOUND";
  if (input.highest?.teamId === input.teamId) return "ALREADY_LEADING";
  if (input.amount !== nextBid(input.rules, input.highest?.amount ?? null, input.player?.basePrice)) return "BID_CHANGED";
  return checkPurchase(input.rules, input.team, input.amount);
}

/**
 * A manual bid may skip ladder steps: any step from the next bid up to the team's legal maximum, by a team
 * that is not already leading, and only while the highest bid is still the one the operator saw.
 */
export function checkManualBid(input: ManualBidCheckInput): SaleRejection | null {
  const lot = checkLot(input);
  if (lot) return lot;
  if (!input.team) return "TEAM_NOT_FOUND";
  if ((input.highest?.amount ?? null) !== input.expectedHighest) return "BID_CHANGED";
  if (input.highest?.teamId === input.teamId) return "ALREADY_LEADING";
  if (!Number.isSafeInteger(input.amount)) return "PRICE_NOT_WHOLE";
  if (input.amount < input.rules.minimumBid) return "PRICE_BELOW_MINIMUM";
  if (input.amount < nextBid(input.rules, input.highest?.amount ?? null, input.player?.basePrice)) return "BID_TOO_LOW";
  return checkPurchase(input.rules, input.team, input.amount);
}

/** Every rule a sale must pass: only to the highest bidder, at the highest bid. */
export function checkSale(input: SaleCheckInput): SaleRejection | null {
  const lot = checkLot(input);
  if (lot) return lot;
  if (!input.highest) return "NO_BIDS";
  if (input.highest.teamId !== input.teamId || input.highest.amount !== input.price) return "NOT_HIGHEST_BID";
  return checkPurchase(input.rules, input.team, input.price);
}

/** Unsold only when nobody has bid: once there is a bid, the player goes to the highest bidder (or the bids are undone). */
export function checkUnsold(input: { status: AuctionStatus; currentPlayerId: string | null; lotOpen: boolean; player: { id: string; status: AuctionPlayerStatus } | null; hasBids: boolean }): SaleRejection | null {
  return checkLot(input) ?? (input.hasBids ? "BIDS_OPEN" : null);
}

/** Moving to another player is safe only when the player on screen has no live bids. */
export function checkSelect(input: { status: AuctionStatus; player: { id: string; status: AuctionPlayerStatus } | null; openBids: boolean }): SaleRejection | null {
  if (input.status !== "ACTIVE") return "AUCTION_NOT_ACTIVE";
  if (!input.player) return "PLAYER_NOT_FOUND";
  if (input.player.status === "SOLD") return "PLAYER_ALREADY_SOLD";
  if (input.openBids) return "BIDS_OPEN";
  return null;
}

export interface CorrectionCheckInput {
  rules: AuctionRules;
  status: AuctionStatus;
  /** The live sale being corrected. */
  sale: { teamId: string; price: number; active: boolean } | null;
  /** Corrected team's live ledger (before the correction). */
  target: (TeamLedger & { id: string }) | null;
  price: number;
}

/**
 * The target team's position once the original sale is taken back. A correction
 * within the same team frees that sale's money and slot first.
 */
export function correctionLedger(input: Pick<CorrectionCheckInput, "sale" | "target">): TeamLedger | null {
  const { sale, target } = input;
  if (!target) return null;
  return sale && sale.teamId === target.id
    ? { initialBudget: target.initialBudget, spent: target.spent - sale.price, purchased: target.purchased - 1 }
    : { initialBudget: target.initialBudget, spent: target.spent, purchased: target.purchased };
}

/** Rules for replacing a live sale with a corrected one (team and/or price). */
export function checkCorrection(input: CorrectionCheckInput): SaleRejection | null {
  if (input.status !== "ACTIVE" && input.status !== "PAUSED") return "AUCTION_CLOSED";
  if (!input.sale || !input.sale.active) return "SALE_NOT_ACTIVE";
  if (!input.target) return "TEAM_NOT_FOUND";
  if (input.target.id === input.sale.teamId && input.price === input.sale.price) return "NO_CHANGE";
  return checkPurchase(input.rules, correctionLedger(input), input.price);
}

export type CorrectionAction = "CHANGE_PRICE" | "CHANGE_TEAM" | "CHANGE_PRICE_TEAM";

export function correctionAction(from: { teamId: string; price: number }, to: { teamId: string; price: number }): CorrectionAction | null {
  const team = from.teamId !== to.teamId;
  const price = from.price !== to.price;
  return team && price ? "CHANGE_PRICE_TEAM" : team ? "CHANGE_TEAM" : price ? "CHANGE_PRICE" : null;
}

export const REASON_MIN = 5;
export const REASON_MAX = 300;
export const validReason = (reason: unknown): reason is string =>
  typeof reason === "string" && reason.trim().length >= REASON_MIN && reason.trim().length <= REASON_MAX;

export function describeRejection(r: SaleRejection, rules: AuctionRules, pos?: TeamPosition): string {
  const inr = formatInr;
  switch (r) {
    case "AUCTION_NOT_ACTIVE":
      return "The auction is not running. Start or resume it first.";
    case "PLAYER_NOT_FOUND":
      return "That player is not in the auction pool. (Icon players are pre-assigned and never auctioned.)";
    case "PLAYER_NOT_SELECTED":
      return "Select this player first: they are not the player on screen.";
    case "PLAYER_ALREADY_SOLD":
      return "This player has already been sold.";
    case "TEAM_NOT_FOUND":
      return "Choose a valid team.";
    case "PRICE_NOT_WHOLE":
      return "Enter the price in whole rupees (no paise).";
    case "PRICE_BELOW_MINIMUM":
      return `The minimum sale price is ${inr(rules.minimumBid)}.`;
    case "PRICE_ABOVE_MAXIMUM":
      return `The maximum sale price is ${inr(rules.maximumBid)}.`;
    case "PRICE_NOT_ON_LADDER":
      return `Prices follow the bid ladder: ${inr(rules.minimumBid)}, then +${inr(rules.bidIncrementSmall)} up to ${inr(rules.bidIncrementThreshold)}, then +${inr(rules.bidIncrementLarge)}.`;
    case "TEAM_FULL":
      return `This team already has ${rules.playersPerTeam} auction players.`;
    case "INSUFFICIENT_BUDGET":
      return pos ? `This team has only ${inr(pos.remaining)} left; the most it can bid now is ${inr(pos.maxNextPrice)}.` : "This team does not have enough budget.";
    case "AUCTION_CLOSED":
      return "Corrections are only possible while the auction is running or paused.";
    case "SALE_NOT_ACTIVE":
      return "That sale has already been corrected or undone. Correct the current sale instead.";
    case "NO_CHANGE":
      return "Change the team, the price or both.";
    case "BIDDING_CLOSED":
      return "Bidding is closed for this player. Select the player again to reopen bidding.";
    case "ALREADY_LEADING":
      return "This team already has the highest bid.";
    case "BID_CHANGED":
      return "The bid has moved on. Check the current bid and try again.";
    case "BID_TOO_LOW":
      return "A bid must beat the highest bid by at least one ladder step.";
    case "NO_BIDS":
      return "No bids yet: a player can only be sold to the highest bidder.";
    case "NOT_HIGHEST_BID":
      return "A player can only be sold to the highest bidder, at the highest bid.";
    case "BIDS_OPEN":
      return "There are bids on the player on screen. Sell to the highest bidder, or undo the bids first.";
    case "RESERVE_VIOLATION":
      return pos
        ? `This team can bid at most ${inr(pos.maxNextPrice)}: it must keep ${inr(Math.max(0, pos.slotsLeft - 1) * rules.minimumBid)} for its other ${Math.max(0, pos.slotsLeft - 1)} open slots.`
        : "This price would leave the team unable to complete its squad.";
  }
}

export type TransitionRejection =
  | "POOL_NOT_LOADED"
  | "POOL_SIZE_MISMATCH"
  | "ICONS_INCOMPLETE"
  | "INVALID_TRANSITION"
  | "PLAYERS_UNSOLD"
  | "SQUADS_INCOMPLETE"
  | "BUDGET_EXCEEDED";

export interface CompletionInput {
  rules: AuctionRules;
  teamCount: number;
  iconCount: number;
  poolSize: number;
  soldCount: number;
  teams: TeamLedger[];
}

/** Pool and icon requirements for starting: every team needs exactly playersPerTeam auction players. */
export function checkStart(input: CompletionInput): TransitionRejection | null {
  if (input.poolSize === 0) return "POOL_NOT_LOADED";
  if (input.poolSize !== input.teamCount * input.rules.playersPerTeam) return "POOL_SIZE_MISMATCH";
  if (input.iconCount !== input.teamCount) return "ICONS_INCOMPLETE";
  return null;
}

export function checkCompletion(input: CompletionInput): TransitionRejection | null {
  const start = checkStart(input);
  if (start) return start;
  if (input.soldCount !== input.poolSize) return "PLAYERS_UNSOLD";
  if (input.teams.some((t) => t.purchased !== input.rules.playersPerTeam)) return "SQUADS_INCOMPLETE";
  if (input.teams.some((t) => t.spent > t.initialBudget)) return "BUDGET_EXCEEDED";
  return null;
}

export function describeTransition(r: TransitionRejection, input: CompletionInput): string {
  const need = input.teamCount * input.rules.playersPerTeam;
  switch (r) {
    case "POOL_NOT_LOADED":
      return "Load the Victory Cup player pool first.";
    case "POOL_SIZE_MISMATCH":
      return `The pool has ${input.poolSize} players but ${input.teamCount} teams × ${input.rules.playersPerTeam} needs exactly ${need}.`;
    case "ICONS_INCOMPLETE":
      return `Every team needs its icon player (${input.iconCount} of ${input.teamCount} set).`;
    case "INVALID_TRANSITION":
      return "That action is not available in the current auction state.";
    case "PLAYERS_UNSOLD":
      return `${input.poolSize - input.soldCount} players are still unsold.`;
    case "SQUADS_INCOMPLETE":
      return `Every team must have exactly ${input.rules.playersPerTeam} auction players.`;
    case "BUDGET_EXCEEDED":
      return "A team is over budget.";
  }
}

const TRANSITIONS: Record<"start" | "pause" | "resume" | "complete", { from: AuctionStatus[]; to: AuctionStatus }> = {
  start: { from: ["NOT_STARTED"], to: "ACTIVE" },
  pause: { from: ["ACTIVE"], to: "PAUSED" },
  resume: { from: ["PAUSED"], to: "ACTIVE" },
  complete: { from: ["ACTIVE", "PAUSED"], to: "COMPLETED" },
};

export function transitionTarget(action: keyof typeof TRANSITIONS, from: AuctionStatus): AuctionStatus | null {
  const t = TRANSITIONS[action];
  return t.from.includes(from) ? t.to : null;
}

export function formatInr(n: number): string {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}
