// Victory Cup auction rule tests (pure, no network). Run: npm run test:auction
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  checkBid,
  checkManualBid,
  checkCompletion,
  checkCorrection,
  checkSale,
  checkSelect,
  checkStart,
  checkUnsold,
  correctionAction,
  correctionLedger,
  ladderFloor,
  nextBid,
  onLadder,
  teamPosition,
  transitionTarget,
  validReason,
  validRules,
  type AuctionRules,
  type BidCheckInput,
  type CorrectionCheckInput,
  type ManualBidCheckInput,
  type SaleCheckInput,
} from "../src/auction/rules.ts";
import { REQUEST_ID, RESET_PHRASE, phraseMatches, resetEnvironment, superAdminNames } from "../src/auction/reset.ts";
import { teams } from "../src/config/tournament.ts";
import { TOURNAMENT_ID, victoryCup, victoryCupRules } from "../src/config/victory-cup.ts";
import { iconPhotoOf } from "../src/lib/icon-photo.ts";

const rules: AuctionRules = { ...victoryCupRules };
const team = (spent: number, purchased: number) => ({ initialBudget: 4500, spent, purchased });

// ---- Configuration -----------------------------------------------------------

test("tournament size is fixed: 104 auction players + 8 icons = 112; 8 teams × (1 icon + 13) = 14 each", () => {
  assert.equal(victoryCup.totalPlayers, 104);
  assert.equal(victoryCup.iconPlayers, 8);
  assert.equal(victoryCup.totalTeams, 8);
  assert.equal(victoryCup.squadSize, 14);
  assert.equal(teams.length, 8);
  assert.equal(rules.playersPerTeam, 13);
  assert.equal(teams.length * rules.playersPerTeam, victoryCup.totalPlayers);
  assert.equal(victoryCup.totalPlayers + victoryCup.iconPlayers, 112);
  assert.equal(rules.playersPerTeam + 1, victoryCup.squadSize);
  assert.equal(TOURNAMENT_ID, "victory-cup-season-2");
});

test("budget ₹4,500 per team (₹36,000 in all), base ₹100, ladder +₹50 to ₹500 then +₹100", () => {
  assert.equal(rules.teamBudget, 4500);
  assert.equal(rules.teamBudget * teams.length, 36_000);
  assert.equal(rules.minimumBid, 100);
  assert.deepEqual([rules.bidIncrementSmall, rules.bidIncrementThreshold, rules.bidIncrementLarge], [50, 500, 100]);
  assert.equal(validRules(rules), true);
});

test("teams, owners, co-owners and icons exactly as supplied", () => {
  const expected = [
    ["jagganath-warriors", "JAGGANATH WARRIORS", "Sagar Pradhan", undefined, "Sudarshan Barik"],
    ["star-xi", "STAR XI", "Raja", undefined, "Rakesh"],
    ["bajrang-monks", "BAJRANG MONKS", "Pradyumna Dora", "Raja", "Sachin"],
    ["team-rkct", "TEAM RKCT", "Ashutosh", "Chiku", "Ayush"],
    ["royal-boyzz", "ROYAL BOYZZ", "Durga", "Raja", "Sushant Sinku"],
    ["maa-tarini-cricket-team", "MAA TARINI CRICKET TEAM", "Suresh", undefined, "Vijay"],
    ["omm-sai-ram", "OMM SAI RAM", "Dhiraj", undefined, "AJU"],
    ["champions-cricket-team", "CHAMPIONS CRICKET TEAM", "Silu", "Raja", "RAJA (Soubhagya)"],
  ];
  assert.deepEqual(
    teams.map((t) => [t.slug, t.name, t.owner, t.coOwner, t.icon]),
    expected,
  );
  assert.deepEqual(teams.map((t) => t.number), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(teams.find((t) => t.slug === "maa-tarini-cricket-team")?.short, "MTCT");
});

test("8 unique icons, one per team; no icon has a photo until one is supplied for that person", () => {
  assert.equal(new Set(teams.map((t) => t.icon.toLowerCase())).size, 8);
  assert.equal(new Set(teams.map((t) => t.slug)).size, 8);
  for (const t of teams) {
    assert.equal(t.iconPhoto, undefined, `${t.slug}: no icon photo configured`);
    assert.equal(iconPhotoOf(t, t.icon), undefined);
  }
});

// SHA-256 of the organisers' original files (public/Teamlogo/*), copied byte for byte.
const SUPPLIED_ARTWORK: Record<string, { original: string; sha256: string }> = {
  "star-xi": { original: "public/Teamlogo/STARXI.jpeg", sha256: "579f25097d5c14b5b53801d3d88d92823ce549f61eda8c6d14ce7b44c4529bef" },
  "bajrang-monks": { original: "public/Teamlogo/BAJRANGMONK.jpeg", sha256: "1d770d54d4c8d67de1d49431af6fb6501c5ef1259cd79a6ad150649cc5727c44" },
  "team-rkct": { original: "public/Teamlogo/RKCT.jpeg", sha256: "6cce8d25e6b8dbfe8ca5d22512fd15693f4cf0d726132b578d652ad836ea3438" },
  "royal-boyzz": { original: "public/Teamlogo/ROYALBOYZZ.jpeg", sha256: "5deb48e2c8a3455de72cfaddee3ea4265db1fac9918614db78c9eab7a8a245f6" },
};

test("team logos: the organisers' artwork unchanged, new banners for the new teams, monogram for the rest", () => {
  const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
  for (const t of teams) {
    const supplied = SUPPLIED_ARTWORK[t.slug];
    if (supplied) {
      assert.equal(t.logo, `/victory-cup/teams/${t.slug}.jpeg`);
      assert.equal(sha(`public${t.logo}`), supplied.sha256, `${t.slug}: the supplied logo, unchanged`);
      // Where the original is readable, it is the same file.
      let original: string | null = null;
      try {
        original = sha(supplied.original);
      } catch {
        /* original not readable in this environment */
      }
      if (original) assert.equal(original, supplied.sha256, `${t.slug}: byte-identical to ${supplied.original}`);
    } else if (t.slug === "omm-sai-ram" || t.slug === "champions-cricket-team") {
      assert.equal(t.logo, `/victory-cup/teams/${t.slug}.svg`);
      const svg = readFileSync(`public${t.logo}`, "utf8");
      assert.match(svg, /^<svg[^>]+viewBox="0 0 512 512"/);
      assert.doesNotMatch(svg, /<script|href=|xlink:href|<image/i, "self-contained, no scripts or external references");
    } else {
      assert.equal(t.logo, undefined, `${t.slug}: artwork not supplied yet, monogram shown`);
      assert.ok(t.monogram.length >= 2);
    }
    if (t.logo) assert.ok(existsSync(`public${t.logo}`), `${t.logo} exists`);
  }
});

// ---- Bid ladder ---------------------------------------------------------------

test("ladder: ₹100 → 150 → … → 500 → 600 → 700 …", () => {
  const steps = [nextBid(rules, null)];
  while (steps.length < 14) steps.push(nextBid(rules, steps[steps.length - 1]!));
  assert.deepEqual(steps, [100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 700, 800, 900, 1000]);
});

test("onLadder accepts only ladder steps", () => {
  for (const p of [100, 150, 450, 500, 600, 1000, 3300, 4500]) assert.equal(onLadder(rules, p), true, `₹${p}`);
  for (const p of [0, 50, 99, 101, 120, 175, 499, 550, 650, 1050, 3350, 150.5, Number.NaN]) assert.equal(onLadder(rules, p), false, `₹${p}`);
});

test("ladderFloor rounds down to the nearest step", () => {
  assert.deepEqual([99, 100, 149, 475, 500, 549, 650, 1250, 3300].map((x) => ladderFloor(rules, x)), [0, 100, 100, 450, 500, 500, 600, 1200, 3300]);
});

test("invalid rule sets are refused before loading", () => {
  assert.equal(validRules({ ...rules, bidIncrementThreshold: 520 }), false, "threshold must be reachable in small steps");
  assert.equal(validRules({ ...rules, bidIncrementSmall: 0 }), false);
  assert.equal(validRules({ ...rules, teamBudget: 1200 }), false, "budget must cover 13 × base");
  assert.equal(validRules({ ...rules, maximumBid: 50 }), false);
  assert.equal(validRules({ ...rules, playersPerTeam: 1.5 }), false);
});

// ---- Team position -------------------------------------------------------------

test("fresh team: 13 slots, ₹1,300 reserve, highest possible bid ₹3,300", () => {
  const p = teamPosition(rules, team(0, 0));
  assert.deepEqual([p.remaining, p.slotsLeft, p.reserve, p.maxNextPrice], [4500, 13, 1300, 3300]);
});

test("the highest allowed bid is always a ladder step (₹1,050 left with 4 open slots → ₹700)", () => {
  const p = teamPosition(rules, team(3450, 9));
  assert.deepEqual([p.remaining, p.slotsLeft, p.maxNextPrice], [1050, 4, 700]);
  assert.equal(onLadder(rules, p.maxNextPrice), true);
});

test("a full team (13 purchases) cannot buy", () => {
  const p = teamPosition(rules, team(1300, 13));
  assert.deepEqual([p.slotsLeft, p.maxNextPrice, p.canBuy], [0, 0, false]);
});

// ---- Bids ------------------------------------------------------------------------

const bid = (over: Partial<BidCheckInput> = {}): BidCheckInput => ({
  rules,
  status: "ACTIVE",
  currentPlayerId: "p1",
  lotOpen: true,
  player: { id: "p1", status: "AVAILABLE", basePrice: 100 },
  highest: null,
  teamId: "star-xi",
  team: team(0, 0),
  amount: 100,
  ...over,
});

test("first bid is the base price; any other amount is refused", () => {
  assert.equal(checkBid(bid()), null);
  for (const amount of [50, 150, 101, 200]) assert.equal(checkBid(bid({ amount })), "BID_CHANGED", `₹${amount}`);
});

test("each bid is exactly the next ladder step, by a team that is not already leading", () => {
  const top = { teamId: "royal-boyzz", amount: 450 };
  assert.equal(checkBid(bid({ highest: top, amount: 500 })), null);
  assert.equal(checkBid(bid({ highest: top, amount: 550 })), "BID_CHANGED", "no skipping or invalid increments");
  assert.equal(checkBid(bid({ highest: top, amount: 450 })), "BID_CHANGED", "never equal to the highest bid");
  assert.equal(checkBid(bid({ highest: top, amount: 400 })), "BID_CHANGED", "never below the highest bid");
  assert.equal(checkBid(bid({ highest: top, teamId: "royal-boyzz", amount: 500 })), "ALREADY_LEADING");
  assert.equal(checkBid(bid({ highest: { teamId: "royal-boyzz", amount: 500 }, amount: 600 })), null, "₹500 → ₹600");
});

test("bids above the budget, against the reserve, or by a full team are refused", () => {
  // ₹1,100 left with 1 slot: ₹1,200 is more than the team has.
  assert.equal(checkBid(bid({ team: team(3400, 12), highest: { teamId: "x", amount: 1100 }, amount: 1200 })), "INSUFFICIENT_BUDGET");
  assert.equal(checkBid(bid({ team: team(3400, 12), highest: { teamId: "x", amount: 1000 }, amount: 1100 })), null, "last slot may use everything left");
  // ₹1,500 left with 8 slots: ₹700 must stay for the other 7, so ₹800 is the most.
  assert.equal(checkBid(bid({ team: team(3000, 5), highest: { teamId: "x", amount: 800 }, amount: 900 })), "RESERVE_VIOLATION");
  assert.equal(checkBid(bid({ team: team(3000, 5), highest: { teamId: "x", amount: 700 }, amount: 800 })), null);
  assert.equal(checkBid(bid({ team: team(1300, 13) })), "TEAM_FULL");
});

test("bids need a running auction, the player on screen and open bidding", () => {
  assert.equal(checkBid(bid({ status: "PAUSED" })), "AUCTION_NOT_ACTIVE");
  assert.equal(checkBid(bid({ status: "NOT_STARTED" })), "AUCTION_NOT_ACTIVE");
  assert.equal(checkBid(bid({ currentPlayerId: "p2" })), "PLAYER_NOT_SELECTED");
  assert.equal(checkBid(bid({ lotOpen: false })), "BIDDING_CLOSED");
  assert.equal(checkBid(bid({ player: { id: "p1", status: "SOLD", basePrice: 100 } })), "PLAYER_ALREADY_SOLD");
  assert.equal(checkBid(bid({ player: null })), "PLAYER_NOT_FOUND");
  assert.equal(checkBid(bid({ team: null })), "TEAM_NOT_FOUND");
  assert.equal(checkBid(bid({ player: { id: "p1", status: "UNSOLD", basePrice: 100 } })), null, "unsold players return in a later round");
});

// ---- Manual bids (a typed amount; may skip ladder steps) -----------------------------

const at200 = { teamId: "royal-boyzz", amount: 200 };
const manual = (over: Partial<ManualBidCheckInput> = {}): ManualBidCheckInput => ({ ...bid({ highest: at200 }), expectedHighest: 200, amount: 500, ...over });

test("manual bid: any ladder step from the next bid up to the team's maximum", () => {
  for (const amount of [250, 300, 400, 500, 600, 700, 800, 1000, 2000, 3300]) assert.equal(checkManualBid(manual({ amount })), null, `₹${amount} over ₹200`);
  assert.equal(checkManualBid(manual({ highest: null, expectedHighest: null, amount: 100 })), null, "opening at the base price");
  assert.equal(checkManualBid(manual({ highest: null, expectedHighest: null, amount: 500 })), null, "opening above the base price");
  // A different team may top a manual bid with a higher one.
  assert.equal(checkManualBid(manual({ highest: { teamId: "star-xi", amount: 500 }, expectedHighest: 500, teamId: "bajrang-monks", amount: 1000 })), null);
});

test("manual bid: amounts off the configured ladder are refused (above ₹500 the steps are ₹100)", () => {
  for (const amount of [525, 550, 750, 1250, 3350]) assert.equal(checkManualBid(manual({ amount })), "PRICE_NOT_ON_LADDER", `₹${amount}`);
});

test("manual bid: zero, negative, fractional, too low or equal amounts are refused", () => {
  assert.equal(checkManualBid(manual({ amount: 0 })), "PRICE_BELOW_MINIMUM");
  assert.equal(checkManualBid(manual({ amount: -500 })), "PRICE_BELOW_MINIMUM");
  assert.equal(checkManualBid(manual({ amount: 500.5 })), "PRICE_NOT_WHOLE");
  assert.equal(checkManualBid(manual({ amount: Number.NaN })), "PRICE_NOT_WHOLE");
  assert.equal(checkManualBid(manual({ amount: 200 })), "BID_TOO_LOW", "equal to the highest bid");
  assert.equal(checkManualBid(manual({ amount: 150 })), "BID_TOO_LOW", "below the highest bid");
});

test("manual bid: budget, reserve, maximum and quota are the same as for every bid", () => {
  assert.equal(checkManualBid(manual({ amount: 3400 })), "RESERVE_VIOLATION", "a fresh team can bid at most ₹3,300");
  assert.equal(checkManualBid(manual({ amount: 4600 })), "PRICE_ABOVE_MAXIMUM");
  assert.equal(checkManualBid(manual({ team: team(3000, 5), amount: 900 })), "RESERVE_VIOLATION", "₹1,500 left with 8 slots: ₹800 at most");
  assert.equal(checkManualBid(manual({ team: team(3000, 5), amount: 800 })), null);
  assert.equal(checkManualBid(manual({ team: team(3400, 12), amount: 1200 })), "INSUFFICIENT_BUDGET");
  assert.equal(checkManualBid(manual({ team: team(1300, 13), amount: 300 })), "TEAM_FULL");
});

test("manual bid: refused once the bidding has moved on, by the leader, or outside an open lot", () => {
  assert.equal(checkManualBid(manual({ expectedHighest: 150 })), "BID_CHANGED", "stale view: the highest bid is now ₹200");
  assert.equal(checkManualBid(manual({ expectedHighest: null })), "BID_CHANGED", "a bid arrived since the operator looked");
  assert.equal(checkManualBid(manual({ highest: null, expectedHighest: 200 })), "BID_CHANGED", "the bid was undone since");
  assert.equal(checkManualBid(manual({ teamId: "royal-boyzz" })), "ALREADY_LEADING");
  assert.equal(checkManualBid(manual({ status: "NOT_STARTED" })), "AUCTION_NOT_ACTIVE");
  assert.equal(checkManualBid(manual({ status: "PAUSED" })), "AUCTION_NOT_ACTIVE");
  assert.equal(checkManualBid(manual({ player: { id: "p1", status: "SOLD", basePrice: 100 } })), "PLAYER_ALREADY_SOLD");
  assert.equal(checkManualBid(manual({ currentPlayerId: "p2" })), "PLAYER_NOT_SELECTED");
  assert.equal(checkManualBid(manual({ lotOpen: false })), "BIDDING_CLOSED");
  assert.equal(checkManualBid(manual({ team: null })), "TEAM_NOT_FOUND");
});

test("ladder bids are unchanged: still exactly the next step", () => {
  assert.equal(checkBid(bid({ highest: at200, amount: 250 })), null);
  assert.equal(checkBid(bid({ highest: at200, amount: 500 })), "BID_CHANGED", "only a manual bid may skip steps");
});

// ---- Sale, unsold, moving on ---------------------------------------------------------

const sale = (over: Partial<SaleCheckInput> = {}): SaleCheckInput => ({
  rules,
  status: "ACTIVE",
  currentPlayerId: "p1",
  lotOpen: true,
  player: { id: "p1", status: "AVAILABLE" },
  highest: { teamId: "star-xi", amount: 350 },
  teamId: "star-xi",
  team: team(0, 0),
  price: 350,
  ...over,
});

test("a player is sold only to the highest bidder at the highest bid", () => {
  assert.equal(checkSale(sale()), null);
  assert.equal(checkSale(sale({ teamId: "royal-boyzz" })), "NOT_HIGHEST_BID");
  assert.equal(checkSale(sale({ price: 300 })), "NOT_HIGHEST_BID");
  assert.equal(checkSale(sale({ price: 400 })), "NOT_HIGHEST_BID");
  assert.equal(checkSale(sale({ highest: null })), "NO_BIDS");
  assert.equal(checkSale(sale({ lotOpen: false })), "BIDDING_CLOSED");
  assert.equal(checkSale(sale({ status: "PAUSED" })), "AUCTION_NOT_ACTIVE");
  assert.equal(checkSale(sale({ player: { id: "p1", status: "SOLD" } })), "PLAYER_ALREADY_SOLD");
  // The budget is checked again at the sale (a correction may have changed the team meanwhile).
  assert.equal(checkSale(sale({ team: team(4300, 10) })), "INSUFFICIENT_BUDGET");
});

test("unsold only when nobody has bid; moving to another player only without open bids", () => {
  const u = { status: "ACTIVE" as const, currentPlayerId: "p1", lotOpen: true, player: { id: "p1", status: "AVAILABLE" as const }, hasBids: false };
  assert.equal(checkUnsold(u), null);
  assert.equal(checkUnsold({ ...u, hasBids: true }), "BIDS_OPEN");
  assert.equal(checkUnsold({ ...u, lotOpen: false }), "BIDDING_CLOSED");
  assert.equal(checkUnsold({ ...u, currentPlayerId: "p2" }), "PLAYER_NOT_SELECTED");
  const sel = { status: "ACTIVE" as const, player: { id: "p2", status: "AVAILABLE" as const }, openBids: false };
  assert.equal(checkSelect(sel), null);
  assert.equal(checkSelect({ ...sel, openBids: true }), "BIDS_OPEN");
  assert.equal(checkSelect({ ...sel, player: { id: "p2", status: "UNSOLD" } }), null, "second round");
  assert.equal(checkSelect({ ...sel, player: { id: "p2", status: "SOLD" } }), "PLAYER_ALREADY_SOLD");
  assert.equal(checkSelect({ ...sel, status: "PAUSED" }), "AUCTION_NOT_ACTIVE");
});

// ---- Whole-auction simulations -------------------------------------------------------

test("always winning at the highest allowed bid still completes 13 within ₹4,500", () => {
  let ledger = team(0, 0);
  for (let i = 0; i < 13; i++) {
    const p = teamPosition(rules, ledger);
    assert.ok(p.canBuy, `slot ${i + 1} must be affordable`);
    assert.equal(checkSale(sale({ team: ledger, highest: { teamId: "star-xi", amount: p.maxNextPrice }, price: p.maxNextPrice })), null);
    ledger = { ...ledger, spent: ledger.spent + p.maxNextPrice, purchased: ledger.purchased + 1 };
  }
  assert.deepEqual([ledger.purchased, ledger.spent], [13, 4500]);
});

test("random live auctions: 104 players, 8 teams, every bid on the ladder, every squad 13, nobody overspends (300 auctions)", () => {
  const ids = teams.map((t) => t.slug);
  for (let run = 0; run < 300; run++) {
    const ledgers = new Map(ids.map((id) => [id, team(0, 0)]));
    let sold = 0;
    for (let player = 0; player < 104; player++) {
      let highest: { teamId: string; amount: number } | null = null;
      // Bidding war: random eligible teams raise by one step until nobody can or wants to.
      for (let round = 0; round < 200; round++) {
        const amount = nextBid(rules, highest?.amount ?? null);
        const eligible = ids.filter((id) => checkBid(bid({ highest, teamId: id, team: ledgers.get(id)!, amount })) === null);
        // Every invalid amount is refused for every team.
        assert.equal(checkBid(bid({ highest, teamId: ids[0]!, team: ledgers.get(ids[0]!)!, amount: amount + 1 })) !== null, true);
        if (!eligible.length || (highest && Math.random() < 0.35)) break;
        const who = eligible[Math.floor(Math.random() * eligible.length)]!;
        assert.ok(onLadder(rules, amount));
        highest = { teamId: who, amount };
      }
      // With 104 players and 104 open slots, somebody can always open at the base price.
      assert.ok(highest, `player ${player + 1} received a bid`);
      const l = ledgers.get(highest.teamId)!;
      assert.equal(checkSale(sale({ highest, teamId: highest.teamId, team: l, price: highest.amount })), null);
      ledgers.set(highest.teamId, { ...l, spent: l.spent + highest.amount, purchased: l.purchased + 1 });
      sold++;
    }
    assert.equal(sold, 104);
    for (const [id, l] of ledgers) {
      assert.equal(l.purchased, 13, `${id} has 13 purchases`);
      assert.ok(l.spent <= 4500 && l.spent >= 1300, `${id} spent ₹${l.spent}`);
    }
    const input = { rules, teamCount: 8, iconCount: 8, poolSize: 104, soldCount: 104, teams: [...ledgers.values()] };
    assert.equal(checkCompletion(input), null);
  }
});

test("start requires 8 × 13 = 104 auction players and 8 icons", () => {
  const base = { rules, teamCount: 8, iconCount: 8, poolSize: 104, soldCount: 0, teams: [] };
  assert.equal(checkStart(base), null);
  assert.equal(checkStart({ ...base, poolSize: 0 }), "POOL_NOT_LOADED");
  assert.equal(checkStart({ ...base, poolSize: 103 }), "POOL_SIZE_MISMATCH");
  assert.equal(checkStart({ ...base, poolSize: 112 }), "POOL_SIZE_MISMATCH", "icons are never in the pool");
  assert.equal(checkStart({ ...base, iconCount: 7 }), "ICONS_INCOMPLETE");
});

test("completion requires all 104 sold, exactly 13 per team, icons present, nobody over budget", () => {
  const full = Array.from({ length: 8 }, () => team(4000, 13));
  const base = { rules, teamCount: 8, iconCount: 8, poolSize: 104, soldCount: 104, teams: full };
  assert.equal(checkCompletion(base), null);
  assert.equal(checkCompletion({ ...base, soldCount: 103 }), "PLAYERS_UNSOLD");
  assert.equal(checkCompletion({ ...base, teams: [...full.slice(1), team(1200, 12)] }), "SQUADS_INCOMPLETE");
  assert.equal(checkCompletion({ ...base, teams: [...full.slice(1), team(4501, 13)] }), "BUDGET_EXCEEDED");
  assert.equal(checkCompletion({ ...base, iconCount: 7 }), "ICONS_INCOMPLETE");
});

test("status transitions", () => {
  assert.equal(transitionTarget("start", "NOT_STARTED"), "ACTIVE");
  assert.equal(transitionTarget("start", "ACTIVE"), null);
  assert.equal(transitionTarget("pause", "ACTIVE"), "PAUSED");
  assert.equal(transitionTarget("resume", "PAUSED"), "ACTIVE");
  assert.equal(transitionTarget("complete", "PAUSED"), "COMPLETED");
  assert.equal(transitionTarget("complete", "NOT_STARTED"), null);
  assert.equal(transitionTarget("resume", "COMPLETED"), null);
});

// ---- Corrections (super admin) ---------------------------------------------------------

const correction = (over: Partial<CorrectionCheckInput> = {}): CorrectionCheckInput => ({
  rules,
  status: "ACTIVE",
  sale: { teamId: "star-xi", price: 1200, active: true },
  target: { id: "star-xi", ...team(1200, 1) },
  price: 1000,
  ...over,
});

test("correct the price on the same team (the original sale is freed first)", () => {
  assert.equal(checkCorrection(correction()), null);
  assert.equal(correctionAction({ teamId: "star-xi", price: 1200 }, { teamId: "star-xi", price: 1000 }), "CHANGE_PRICE");
  assert.deepEqual(correctionLedger(correction()), { initialBudget: 4500, spent: 0, purchased: 0 });
});

test("corrected prices must be ladder steps", () => {
  assert.equal(checkCorrection(correction({ price: 650 })), "PRICE_NOT_ON_LADDER");
  assert.equal(checkCorrection(correction({ price: 1150 })), "PRICE_NOT_ON_LADDER");
  assert.equal(checkCorrection(correction({ price: 450 })), null);
  assert.equal(checkCorrection(correction({ price: 99 })), "PRICE_BELOW_MINIMUM");
  assert.equal(checkCorrection(correction({ price: 1000.5 })), "PRICE_NOT_WHOLE");
  assert.equal(checkCorrection(correction({ price: 3300 })), null);
  assert.equal(checkCorrection(correction({ price: 3400 })), "RESERVE_VIOLATION");
});

test("change team only / team and price; the target's own budget and reserve apply", () => {
  const royal = { id: "royal-boyzz", ...team(0, 0) };
  assert.equal(checkCorrection(correction({ target: royal, price: 1200 })), null);
  assert.equal(correctionAction({ teamId: "star-xi", price: 1200 }, { teamId: "royal-boyzz", price: 1200 }), "CHANGE_TEAM");
  assert.equal(correctionAction({ teamId: "star-xi", price: 1200 }, { teamId: "royal-boyzz", price: 1500 }), "CHANGE_PRICE_TEAM");
  const poor = { id: "team-rkct", ...team(3200, 2) }; // ₹1,300 left, 11 slots → ₹300 at most
  assert.equal(checkCorrection(correction({ target: poor, price: 400 })), "RESERVE_VIOLATION");
  assert.equal(checkCorrection(correction({ target: poor, price: 300 })), null);
  assert.equal(checkCorrection(correction({ target: { id: "omm-sai-ram", ...team(1300, 13) }, price: 100 })), "TEAM_FULL");
  assert.equal(checkCorrection(correction({ price: 1200 })), "NO_CHANGE");
});

test("corrections only for live sales while the auction runs or is paused; a reason is mandatory", () => {
  assert.equal(checkCorrection(correction({ sale: { teamId: "star-xi", price: 1200, active: false } })), "SALE_NOT_ACTIVE");
  assert.equal(checkCorrection(correction({ status: "PAUSED" })), null);
  assert.equal(checkCorrection(correction({ status: "COMPLETED" })), "AUCTION_CLOSED");
  assert.equal(checkCorrection(correction({ target: null })), "TEAM_NOT_FOUND");
  for (const r of [undefined, null, "", "    ", "abcd", "x".repeat(301)]) assert.equal(validReason(r), false);
  assert.equal(validReason("Wrong team"), true);
});

// ---- HARD RESET contract -----------------------------------------------------------

test("reset phrase must match exactly (the FPL phrase no longer works)", () => {
  assert.equal(RESET_PHRASE, "RESET VICTORY CUP AUCTION");
  assert.equal(phraseMatches(RESET_PHRASE), true);
  for (const v of [RESET_PHRASE.toLowerCase(), `${RESET_PHRASE} `, "RESET FPL SEASON 4 AUCTION", "RESET VICTORY CUP", "", null, undefined, 4]) {
    assert.equal(phraseMatches(v), false, String(v));
  }
});

test("only local preview hosts count as LOCAL", () => {
  for (const u of ["http://localhost:8787/x", "http://127.0.0.1:8787/", "http://[::1]:8787/", "http://vc.localhost/"]) assert.equal(resetEnvironment(u), "LOCAL", u);
  for (const u of ["https://cricket.deeptiranjan.com/", "https://fpl4.example.workers.dev/", "https://localhost.evil.com/", "not a url"]) assert.equal(resetEnvironment(u), "PRODUCTION", u);
});

test("super-admin list: empty means nobody; names normalised; junk ignored", () => {
  assert.equal(superAdminNames(undefined).size, 0);
  assert.equal(superAdminNames("").size, 0);
  assert.deepEqual([...superAdminNames(" Deepti, ops-lead;x  bad name! ")].sort(), ["bad", "deepti", "ops-lead"]);
  assert.ok(REQUEST_ID.test(crypto.randomUUID()));
  assert.ok(!REQUEST_ID.test("not-a-uuid"));
});
