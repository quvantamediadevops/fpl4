#!/usr/bin/env node
/**
 * End-to-end Victory Cup auction test against a LOCAL preview (never production).
 * Security and roles, pool loading (104 + 8 icons), live bidding on the ₹100 → ₹500 (+₹50) → +₹100
 * ladder, invalid and duplicate and simultaneous bids, sale to the highest bidder, unsold and
 * re-auction, budget, reserve and 13-player quotas, pause, super-admin corrections, early close,
 * WebSocket updates, the CSV report, and that public responses carry no secrets.
 *
 *   AUCTION_URL=http://localhost:8787 AUCTION_ADMIN=<super admin> AUCTION_PASSWORD=… \
 *   AUCTION_OPERATOR=<auctioneer> AUCTION_OPERATOR_PASSWORD=… node scripts/auction-smoke.mjs
 *   AUCTION_FULL=1 …   runs one complete auction (all 104 players) instead.
 *
 * The local database must be freshly migrated (status NOT_STARTED, no sales) and the preview must
 * serve the 104-player test fixture (VICTORY_CUP_TEST_FIXTURE=104, localhost only).
 */
import assert from "node:assert/strict";

const BASE = process.env.AUCTION_URL ?? "http://localhost:8787";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) {
  console.error("Refusing to run against a non-local URL:", BASE);
  process.exit(1);
}
const SECRETS = [process.env.AUCTION_PASSWORD, process.env.AUCTION_OPERATOR_PASSWORD].filter(Boolean);
let passed = 0;
const ok = (msg) => {
  passed++;
  console.log(`  ✓ ${msg}`);
};
const key = () => crypto.randomUUID();
const LADDER = [100, 150, 200, 250, 300, 350, 400, 450, 500, ...Array.from({ length: 40 }, (_, i) => 600 + i * 100)];

/** One logged-in browser: its own cookie, CSRF token and rate-limit bucket on the server. */
function client(name, password) {
  let cookie = "";
  let csrf = "";
  async function http(path, { method = "GET", body, origin = BASE, token = csrf, withCookie = true, raw = false } = {}) {
    const headers = { Origin: origin };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers["X-CSRF-Token"] = token;
    if (withCookie && cookie) headers.Cookie = cookie;
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), redirect: "manual" });
    const set = res.headers.get("set-cookie");
    if (set?.startsWith("__Host-fpl_auction=")) cookie = set.split(";")[0];
    const type = res.headers.get("content-type") ?? "";
    return { status: res.status, type, data: type.includes("json") ? await res.json() : await res.text() };
  }
  async function cmd(body, opts) {
    // The room allows a burst of actions per admin per 10 s; this test is faster than any person, so wait it out.
    for (;;) {
      const r = await http("/api/auction/admin/command", { method: "POST", body, ...opts });
      if (r.data?.code !== "RATE_LIMITED") return r;
      await new Promise((res) => setTimeout(res, 2500));
    }
  }
  return {
    name,
    http,
    cmd,
    get cookie() {
      return cookie;
    },
    set cookie(v) {
      cookie = v;
    },
    async login() {
      const r = await http("/api/auction/admin/login", { method: "POST", body: { name, password } });
      assert.equal(r.status, 200, `${name} login`);
      const page = await http("/auction/admin");
      csrf = /name="auction-csrf" content="([^"]+)"/.exec(page.data)?.[1] ?? "";
      assert.ok(csrf.length > 20, `${name}: csrf token rendered`);
      return page.data;
    },
  };
}

const pub = client("public", "");
const admin = client(process.env.AUCTION_ADMIN, process.env.AUCTION_PASSWORD);
const operator = client(process.env.AUCTION_OPERATOR, process.env.AUCTION_OPERATOR_PASSWORD);
const state = async () => (await pub.http("/api/auction/state")).data;

function liveSocket() {
  const ws = new WebSocket(BASE.replace("http", "ws") + "/api/auction/live", { headers: { Origin: BASE } });
  const messages = [];
  const waiters = [];
  ws.addEventListener("message", (e) => {
    if (e.data === "pong") return;
    const msg = JSON.parse(e.data);
    messages.push(msg);
    for (const w of waiters.splice(0)) w(msg);
  });
  const next = (pred = () => true, ms = 6000) =>
    new Promise((resolve, reject) => {
      const hit = messages.find(pred);
      if (hit) return resolve(hit);
      const t = setTimeout(() => reject(new Error("no live message")), ms);
      const check = (m) => (pred(m) ? (clearTimeout(t), resolve(m)) : waiters.push(check));
      waiters.push(check);
    });
  return { ws, messages, next, opened: new Promise((r) => ws.addEventListener("open", r)) };
}

/** Budgets, squads and the bid ledger recomputed independently must match the server. */
async function verifyLedger(label) {
  const st = await state();
  const d = (await admin.http("/api/auction/admin/detail")).data;
  const liveSales = d.sales.filter((x) => !x.reversedAt);
  for (const t of st.teams) {
    const mine = liveSales.filter((x) => x.teamId === t.id);
    const spent = mine.reduce((a, x) => a + x.price, 0);
    assert.equal(t.spent, spent, `${label}: ${t.id} spent`);
    assert.equal(t.purchased, mine.length, `${label}: ${t.id} purchased`);
    assert.equal(t.remaining, 4500 - spent, `${label}: ${t.id} remaining`);
    assert.ok(t.purchased <= 13 && t.remaining >= t.slotsLeft * 100, `${label}: ${t.id} within budget, quota and reserve`);
    assert.ok(t.icon?.name, `${label}: ${t.id} keeps its icon`);
  }
  for (const x of liveSales) assert.ok(LADDER.includes(x.price), `${label}: ₹${x.price} is a ladder step`);
  assert.equal(new Set(liveSales.map((x) => x.playerId)).size, liveSales.length, `${label}: one live sale per player`);
  for (const p of st.players) {
    const sale = liveSales.find((x) => x.playerId === p.id);
    if (p.status === "SOLD") assert.ok(sale && sale.teamId === p.teamId && sale.price === p.price, `${label}: ${p.name} matches its sale`);
    else assert.ok(!sale && p.teamId === null, `${label}: ${p.name} has no live sale`);
  }
  assert.equal(st.counts.squadMembers, st.counts.sold + 8, `${label}: squad members = sold + 8 icons`);
  return { st, d };
}

/** Selects a player and runs bids [team, amount] in order; returns the last response. */
async function auctionPlayer(c, playerId, bids) {
  let r = await c.cmd({ type: "select", playerId });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  for (const [teamId, amount] of bids) {
    r = await c.cmd({ type: "bid", playerId, teamId, amount, idempotencyKey: key() });
    assert.equal(r.status, 200, `${teamId} ₹${amount}: ${JSON.stringify(r.data.message ?? r.data)}`);
  }
  return r;
}
const sell = (c, s) => c.cmd({ type: "sell", playerId: s.bidding.playerId, teamId: s.bidding.highest.teamId, price: s.bidding.highest.amount, idempotencyKey: key() });

console.log(`Victory Cup auction test → ${BASE}${process.env.AUCTION_FULL ? " (full auction)" : ""}`);

// ---- Security and roles ---------------------------------------------------------
let s = await state();
assert.equal(s.status, "NOT_STARTED", "database must be freshly migrated");
assert.deepEqual(
  s.teams.map((t) => t.id),
  ["jagganath-warriors", "star-xi", "bajrang-monks", "team-rkct", "royal-boyzz", "maa-tarini-cricket-team", "omm-sai-ram", "champions-cricket-team"],
);
ok("public state readable; the 8 Victory Cup teams in order; NOT_STARTED");

assert.equal((await pub.cmd({ type: "start" })).status, 401);
assert.equal((await pub.cmd({ type: "bid", playerId: "x", teamId: "star-xi", amount: 100, idempotencyKey: key() })).status, 401);
assert.equal((await pub.http("/api/auction/admin/detail")).status, 401);
assert.equal((await pub.http("/api/auction/admin/report")).status, 401);
const loginPage = await pub.http("/auction/admin");
assert.ok(!/auction-csrf/.test(loginPage.data) && /password/i.test(loginPage.data), "public sees only the sign-in form");
ok("public: no bidding, no commands, no admin detail or report (401); control room shows only the sign-in form");

assert.equal((await pub.http("/api/auction/admin/login", { method: "POST", body: { name: admin.name, password: "wrong-password" } })).status, 401);
assert.equal((await pub.http("/api/auction/admin/login", { method: "POST", body: { name: admin.name, password: process.env.AUCTION_PASSWORD }, origin: "https://evil.example" })).status, 403);
await admin.login();
await operator.login();
const good = admin.cookie;
admin.cookie = good.slice(0, -2) + (good.endsWith("A") ? "BB" : "AA");
assert.equal((await admin.http("/api/auction/admin/detail")).status, 401);
admin.cookie = good;
assert.equal((await admin.cmd({ type: "start" }, { token: "bad-token-bad-token-bad" })).status, 403);
assert.equal((await admin.cmd({ type: "start" }, { origin: "https://evil.example" })).status, 403);
assert.equal((await admin.cmd({ type: "drop-tables" })).status, 400);
ok("wrong password 401, foreign origin 403, tampered cookie 401, bad CSRF 403, unknown command 400");

for (const body of [
  { type: "loadPool" },
  { type: "start" },
  { type: "complete" },
  { type: "complete", force: true, reason: "Trying to close" },
  { type: "correct", saleId: crypto.randomUUID(), teamId: "star-xi", price: 100, reason: "Not allowed", idempotencyKey: key() },
  { type: "undo", saleId: crypto.randomUUID(), reason: "Not allowed", idempotencyKey: key() },
  { type: "reopen", playerId: "x", reason: "Not allowed", idempotencyKey: key() },
]) {
  const r = await operator.cmd(body);
  assert.equal(r.status, 403, `auctioneer ${body.type}`);
  assert.equal(r.data.code, "FORBIDDEN");
}
const opPage = await operator.http("/auction/admin");
assert.ok(/AUCTIONEER/.test(opPage.data) && !/DANGER ZONE/i.test(opPage.data), "auctioneer sees no Danger Zone");
ok("auctioneer cannot load the pool, start, complete, close early, correct, undo or reopen (403); no Danger Zone");

// ---- Pool ---------------------------------------------------------------------------
let r = await admin.cmd({ type: "start" });
assert.equal(r.data.code, "POOL_NOT_LOADED");
r = await admin.cmd({ type: "loadPool" });
assert.equal(r.status, 200, JSON.stringify(r.data));
s = r.data.snapshot;
assert.equal(s.tournament, "victory-cup-season-2");
assert.equal(s.counts.pool, 104);
assert.equal(s.counts.icons, 8);
assert.equal(s.counts.squadCapacity, 112);
assert.deepEqual(
  [s.rules.teamBudget, s.rules.playersPerTeam, s.rules.minimumBid, s.rules.bidIncrementSmall, s.rules.bidIncrementThreshold, s.rules.bidIncrementLarge],
  [4500, 13, 100, 50, 500, 100],
);
const ICONS = { "jagganath-warriors": "Sudarshan Barik", "star-xi": "Rakesh", "bajrang-monks": "Sachin", "team-rkct": "Ayush", "royal-boyzz": "Sushant Sinku", "maa-tarini-cricket-team": "Vijay", "omm-sai-ram": "AJU", "champions-cricket-team": "RAJA (Soubhagya)" };
assert.deepEqual(Object.fromEntries(s.teams.map((t) => [t.id, t.icon?.name])), ICONS);
assert.ok(s.teams.every((t) => t.purchased === 0 && t.spent === 0 && t.remaining === 4500 && t.slotsLeft === 13 && t.maxNextPrice === 3300));
assert.ok(s.players.every((p) => p.basePrice === 100 && p.status === "AVAILABLE"));
assert.equal(new Set(s.players.map((p) => p.id)).size, 104, "no duplicate players");
const iconNames = new Set(Object.values(ICONS).map((n) => n.toLowerCase()));
assert.ok(!s.players.some((p) => iconNames.has(p.name.toLowerCase())), "no icon in the auction pool");
assert.deepEqual([...new Set(s.players.map((p) => p.role))].sort(), ["ALL-ROUNDER", "BATSMAN", "BOWLER", "WICKET-KEEPER"]);
ok("pool: 104 auction players + 8 pre-assigned icons (112), rules ₹4,500 / 13 / ₹100 / ladder, every purse full, icons not in the pool, 4 roles");

const live = liveSocket();
await live.opened;
assert.equal((await live.next((m) => m.type === "state")).snapshot.version, s.version);
ok("WebSocket connects and receives the current state");

r = await admin.cmd({ type: "start" });
assert.equal(r.data.snapshot.status, "ACTIVE");
await live.next((m) => m.snapshot?.status === "ACTIVE");
assert.equal((await admin.cmd({ type: "loadPool" })).data.code, "POOL_LOCKED");
ok("auction started (screens notified); pool locked");

const T = s.teams.map((t) => t.id);
const order = [...s.players].sort((a, b) => a.order - b.order).map((p) => p.id);
let cursor = 0;
const nextPlayer = () => order[cursor++];

if (process.env.AUCTION_FULL) {
  // ---- One complete auction: every player sold through random bidding wars --------------------
  const clients = [operator, admin];
  let lot = 0;
  for (const playerId of order) {
    const c = clients[lot++ % 2];
    let snap = (await c.cmd({ type: "select", playerId })).data.snapshot;
    for (let round = 0; round < 60; round++) {
      const amount = snap.bidding.nextAmount;
      const eligible = snap.teams.filter((t) => t.slotsLeft > 0 && t.id !== snap.bidding.highest?.teamId && amount <= t.maxNextPrice);
      if (!eligible.length || (snap.bidding.highest && Math.random() < 0.4)) break;
      const t = eligible[Math.floor(Math.random() * eligible.length)];
      const res = await c.cmd({ type: "bid", playerId, teamId: t.id, amount, idempotencyKey: key() });
      assert.equal(res.status, 200, JSON.stringify(res.data));
      snap = res.data.snapshot;
    }
    assert.ok(snap.bidding.highest, "someone can always open at the base price");
    const res = await sell(c, snap);
    assert.equal(res.status, 200, JSON.stringify(res.data));
  }
  const { st } = await verifyLedger("full auction");
  assert.equal(st.counts.sold, 104);
  assert.ok(st.teams.every((t) => t.purchased === 13 && t.slotsLeft === 0 && t.spent <= 4500));
  assert.equal(st.counts.squadMembers, 112);
  r = await admin.cmd({ type: "complete" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.snapshot.status, "COMPLETED");
  ok(`complete auction: 104 sold across ${lot} lots, every team 13 + icon = 14, ₹${st.counts.spent.toLocaleString("en-IN")} spent, completed normally`);
  console.log(`\nAll ${passed} checks passed.`);
  live.ws.close();
  process.exit(0);
}

// ---- Bidding ------------------------------------------------------------------------
const p1 = nextPlayer();
r = await operator.cmd({ type: "bid", playerId: p1, teamId: T[1], amount: 100, idempotencyKey: key() });
assert.equal(r.data.code, "PLAYER_NOT_SELECTED");
r = await operator.cmd({ type: "select", playerId: p1 });
s = r.data.snapshot;
assert.deepEqual([s.bidding.open, s.bidding.playerId, s.bidding.nextAmount, s.bidding.lotNumber, s.bidding.highest], [true, p1, 100, 1, null]);
ok("auctioneer puts player 1 on screen: bidding open, opening bid ₹100, lot 1");

for (const [amount, code] of [[150, "BID_CHANGED"], [50, "BID_CHANGED"], [100.5, "BID_CHANGED"], [0, "BID_CHANGED"]]) {
  assert.equal((await operator.cmd({ type: "bid", playerId: p1, teamId: T[1], amount, idempotencyKey: key() })).data.code, code, `₹${amount}`);
}
assert.equal((await operator.cmd({ type: "bid", playerId: p1, teamId: T[1], amount: "100", idempotencyKey: key() })).status, 400);
assert.equal((await operator.cmd({ type: "bid", playerId: p1, teamId: "not-a-team", amount: 100, idempotencyKey: key() })).data.code, "TEAM_NOT_FOUND");
assert.equal((await operator.cmd({ type: "bid", playerId: order[50], teamId: T[1], amount: 100, idempotencyKey: key() })).data.code, "PLAYER_NOT_SELECTED");
ok("invalid opening bids refused: ₹150, ₹50, ₹100.50, ₹0, text amount, unknown team, player not on screen");

// The ladder, alternating two teams: ₹100 → ₹150 → … → ₹500 → ₹600 → ₹700.
const seen = [];
for (let i = 0; i < 11; i++) {
  const teamId = T[1 + (i % 2)];
  const expected = LADDER[i];
  r = await operator.cmd({ type: "bid", playerId: p1, teamId, amount: expected, idempotencyKey: key() });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  seen.push(r.data.snapshot.bidding.highest.amount);
  assert.equal(r.data.snapshot.bidding.nextAmount, LADDER[i + 1]);
}
assert.deepEqual(seen, [100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 700]);
await live.next((m) => m.snapshot?.bidding?.highest?.amount === 700);
ok("bid ladder ₹100 → 150 → … → 500 → 600 → 700; screens receive every bid");

s = await state();
const leader = s.bidding.highest.teamId;
assert.equal((await operator.cmd({ type: "bid", playerId: p1, teamId: leader, amount: 800, idempotencyKey: key() })).data.code, "ALREADY_LEADING");
assert.equal((await operator.cmd({ type: "bid", playerId: p1, teamId: T[3], amount: 700, idempotencyKey: key() })).data.code, "BID_CHANGED");
assert.equal((await operator.cmd({ type: "bid", playerId: p1, teamId: T[3], amount: 650, idempotencyKey: key() })).data.code, "BID_CHANGED");
assert.equal((await operator.cmd({ type: "bid", playerId: p1, teamId: T[3], amount: 900, idempotencyKey: key() })).data.code, "BID_CHANGED");
ok("refused: the leader raising itself, an equal bid, ₹650 (not a step), skipping a step");

// Duplicate submission (double-click): one bid.
const dk = key();
const [b1, b2] = await Promise.all([
  operator.cmd({ type: "bid", playerId: p1, teamId: T[3], amount: 800, idempotencyKey: dk }),
  operator.cmd({ type: "bid", playerId: p1, teamId: T[3], amount: 800, idempotencyKey: dk }),
]);
assert.ok(b1.status === 200 && b2.status === 200);
assert.equal([b1, b2].filter((x) => x.data.duplicate).length, 1);
assert.equal(b1.data.bidId, b2.data.bidId);
s = await state();
assert.equal(s.bidding.bids.filter((b) => b.amount === 800).length, 1);
ok("double-click on the same bid → recorded once");

// Simultaneous bids for the same amount by every other team: exactly one wins.
const rivals = T.filter((t) => t !== T[3]);
const burst = await Promise.all(rivals.map((teamId) => operator.cmd({ type: "bid", playerId: p1, teamId, amount: 900, idempotencyKey: key() })));
assert.equal(burst.filter((x) => x.status === 200).length, 1, "exactly one ₹900 bid");
assert.ok(burst.every((x) => x.status === 200 || ["BID_CHANGED", "ALREADY_LEADING", "STATE_CHANGED"].includes(x.data.code)));
s = await state();
assert.equal(s.bidding.highest.amount, 900);
assert.equal(s.bidding.bids.length, 13);
ok(`${rivals.length} simultaneous ₹900 bids → exactly one accepted, the rest refused cleanly`);

// While bids are open: no unsold, no moving to another player.
assert.equal((await operator.cmd({ type: "unsold", playerId: p1 })).data.code, "BIDS_OPEN");
assert.equal((await operator.cmd({ type: "select", playerId: order[1] })).data.code, "BIDS_OPEN");
ok("with live bids: unsold refused, next/previous player refused");

// Undo the last bid (a mistaken click).
const top = s.bidding.highest;
const prevTop = s.bidding.bids[1];
assert.equal((await operator.cmd({ type: "undoBid", bidId: prevTop.bidId })).data.code, "BID_NOT_LATEST");
r = await operator.cmd({ type: "undoBid", bidId: top.bidId });
assert.equal(r.status, 200);
assert.equal(r.data.snapshot.bidding.highest.bidId, prevTop.bidId);
assert.equal(r.data.snapshot.bidding.nextAmount, 900);
assert.equal((await operator.cmd({ type: "undoBid", bidId: top.bidId })).data.duplicate, true);
const d1 = (await admin.http("/api/auction/admin/detail")).data;
assert.ok(d1.bids.find((b) => b.bidId === top.bidId && b.retractedAt && b.retractedBy === operator.name), "the undone bid stays in the audit log");
ok("undo last bid: ₹900 retracted (kept in the audit log), ₹800 leads again; only the latest bid can be undone; repeat is a no-op");

// Sale: only to the highest bidder at the highest bid.
s = await state();
assert.equal((await operator.cmd({ type: "sell", playerId: p1, teamId: T[1], price: 800, idempotencyKey: key() })).data.code, "NOT_HIGHEST_BID");
assert.equal((await operator.cmd({ type: "sell", playerId: p1, teamId: T[3], price: 700, idempotencyKey: key() })).data.code, "NOT_HIGHEST_BID");
const sk = key();
const [s1, s2] = await Promise.all([
  operator.cmd({ type: "sell", playerId: p1, teamId: T[3], price: 800, idempotencyKey: sk }),
  operator.cmd({ type: "sell", playerId: p1, teamId: T[3], price: 800, idempotencyKey: sk }),
]);
assert.ok(s1.status === 200 && s2.status === 200 && s1.data.saleId === s2.data.saleId);
s = await state();
const buyer = s.teams.find((t) => t.id === T[3]);
assert.deepEqual([buyer.spent, buyer.remaining, buyer.purchased, buyer.slotsLeft], [800, 3700, 1, 12]);
assert.equal(s.players.find((p) => p.id === p1).status, "SOLD");
assert.equal(s.bidding.open, false);
await live.next((m) => m.snapshot?.lastEvent?.type === "PLAYER_SOLD" && m.snapshot.lastEvent.amount === 800);
assert.equal((await operator.cmd({ type: "bid", playerId: p1, teamId: T[4], amount: 900, idempotencyKey: key() })).data.code, "PLAYER_ALREADY_SOLD");
assert.equal((await operator.cmd({ type: "select", playerId: p1 })).data.code, "PLAYER_ALREADY_SOLD");
let { d } = await verifyLedger("first sale");
assert.equal(d.sales.find((x) => x.saleId === s1.data.saleId).lotNumber, 1);
ok("SOLD only to the highest bidder at ₹800 (double-click → one sale, lot 1 recorded): purse ₹3,700, 1/13 bought, squad 2/14; no more bids");

// ---- Unsold and a second round ----------------------------------------------------------
const p2 = nextPlayer();
await operator.cmd({ type: "select", playerId: p2 });
r = await operator.cmd({ type: "unsold", playerId: p2 });
assert.equal(r.status, 200);
s = r.data.snapshot;
assert.equal(s.players.find((p) => p.id === p2).status, "UNSOLD");
assert.equal(s.counts.spent, 800, "unsold changes no budget");
await live.next((m) => m.snapshot?.lastEvent?.type === "PLAYER_UNSOLD");
assert.equal((await operator.cmd({ type: "bid", playerId: p2, teamId: T[0], amount: 100, idempotencyKey: key() })).data.code, "BIDDING_CLOSED");
r = await auctionPlayer(operator, p2, [[T[0], 100]]);
assert.equal(r.data.snapshot.bidding.lotNumber, 3, "second round is a new lot");
r = await sell(operator, r.data.snapshot);
assert.equal(r.status, 200);
({ d } = await verifyLedger("second round"));
assert.equal(d.sales.filter((x) => x.playerId === p2).length, 1, "no duplicate player record");
assert.ok(d.events.some((e) => e.type === "PLAYER_UNSOLD" && e.playerId === p2));
ok("UNSOLD: no budget change, bidding closed, screens notified; second round (new lot) sells it once at ₹100");

// ---- Budget reserve ----------------------------------------------------------------------
// A bidding war up to ₹3,300, the most a fresh team can bid (₹4,500 − 12 × ₹100).
const p3 = nextPlayer();
const R = T[5];
const S2 = T[6];
const war = LADDER.slice(0, LADDER.indexOf(3300) + 1).map((amount, i) => [i % 2 === 0 ? R : S2, amount]);
r = await auctionPlayer(operator, p3, war);
assert.equal(r.data.snapshot.bidding.highest.teamId, R);
assert.equal((await operator.cmd({ type: "bid", playerId: p3, teamId: S2, amount: 3400, idempotencyKey: key() })).data.code, "RESERVE_VIOLATION");
r = await sell(operator, r.data.snapshot);
s = r.data.snapshot;
assert.deepEqual([s.teams.find((t) => t.id === R).remaining, s.teams.find((t) => t.id === R).maxNextPrice], [1200, 100]);
const p4 = nextPlayer();
await auctionPlayer(operator, p4, [[R, 100], [S2, 150]]);
r = await operator.cmd({ type: "bid", playerId: p4, teamId: R, amount: 200, idempotencyKey: key() });
assert.equal(r.data.code, "RESERVE_VIOLATION");
r = await sell(operator, await state());
assert.equal(r.status, 200);
await verifyLedger("reserve");
ok("₹3,400 refused (a fresh team can bid at most ₹3,300); after a ₹3,300 buy the team keeps ₹1,200 for 12 slots, so ₹200 is refused and ₹100 allowed");

// ---- 13 purchases: the team is full ---------------------------------------------------------
const F = T[7];
for (let k = 0; k < 13; k++) {
  const res = await auctionPlayer(operator, nextPlayer(), [[F, 100]]);
  assert.equal((await sell(operator, res.data.snapshot)).status, 200);
}
s = await state();
const full = s.teams.find((t) => t.id === F);
assert.deepEqual([full.purchased, full.slotsLeft, full.spent, full.remaining, full.maxNextPrice], [13, 0, 1300, 3200, 0]);
const p5 = nextPlayer();
await operator.cmd({ type: "select", playerId: p5 });
assert.equal((await operator.cmd({ type: "bid", playerId: p5, teamId: F, amount: 100, idempotencyKey: key() })).data.code, "TEAM_FULL");
await verifyLedger("full team");
ok("a team with 13 purchases (squad 14/14) cannot bid: TEAM_FULL, although it still has ₹3,200");

// ---- Pause -------------------------------------------------------------------------------
await operator.cmd({ type: "bid", playerId: p5, teamId: T[0], amount: 100, idempotencyKey: key() });
await operator.cmd({ type: "pause" });
assert.equal((await operator.cmd({ type: "bid", playerId: p5, teamId: T[1], amount: 150, idempotencyKey: key() })).data.code, "AUCTION_NOT_ACTIVE");
assert.equal((await operator.cmd({ type: "sell", playerId: p5, teamId: T[0], price: 100, idempotencyKey: key() })).data.code, "AUCTION_NOT_ACTIVE");
s = await state();
assert.equal((await operator.cmd({ type: "undoBid", bidId: s.bidding.highest.bidId })).status, 200, "a mistaken bid can be undone while paused");
await operator.cmd({ type: "resume" });
r = await operator.cmd({ type: "unsold", playerId: p5 });
assert.equal(r.status, 200);
ok("auctioneer pauses: bids and sales refused, a mistaken bid can still be undone; resumes");

// ---- Manual bids --------------------------------------------------------------------------
// A typed amount that may skip ladder steps; the same budget, reserve, quota, race, undo and audit rules as every bid.
const pm = nextPlayer();
const manual = (teamId, amount, expectedHighest, k = key()) => operator.cmd({ type: "manualBid", playerId: pm, teamId, amount, expectedHighest, idempotencyKey: k });
assert.equal((await pub.cmd({ type: "manualBid", playerId: pm, teamId: T[1], amount: 500, expectedHighest: null, idempotencyKey: key() })).status, 401);
assert.equal((await manual(T[1], 500, null)).data.code, "PLAYER_NOT_SELECTED");
await operator.cmd({ type: "select", playerId: pm });
for (const shape of [{ amount: "500", expectedHighest: null }, { amount: 500 }, { amount: 500, expectedHighest: "0" }, { amount: 500, expectedHighest: 0.5 }]) {
  assert.equal((await operator.cmd({ type: "manualBid", playerId: pm, teamId: T[1], idempotencyKey: key(), ...shape })).status, 400, JSON.stringify(shape));
}
for (const [amount, code] of [
  [0, "PRICE_BELOW_MINIMUM"],
  [-500, "PRICE_BELOW_MINIMUM"],
  [250.5, "PRICE_NOT_WHOLE"],
  [525, "PRICE_NOT_ON_LADDER"],
  [550, "PRICE_NOT_ON_LADDER"],
  [750, "PRICE_NOT_ON_LADDER"],
  [3400, "RESERVE_VIOLATION"],
  [4600, "PRICE_ABOVE_MAXIMUM"],
]) {
  assert.equal((await manual(T[1], amount, null)).data.code, code, `₹${amount}`);
}
assert.equal((await manual(F, 300, null)).data.code, "TEAM_FULL");
assert.equal((await manual(R, 200, null)).data.code, "RESERVE_VIOLATION", "after its ₹3,300 buy the team can bid at most ₹100");
assert.equal((await manual(T[1], 500, 200)).data.code, "BID_CHANGED", "stale screen");
ok("manual bids refused: logged out (401), player not on screen, bad shapes (400), ₹0, negative, ₹250.50, ₹525 / ₹550 / ₹750 (off the ladder), reserve, maximum, full team, stale screen");

r = await manual(T[1], 250, null);
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.deepEqual([r.data.snapshot.bidding.highest.teamId, r.data.snapshot.bidding.highest.amount, r.data.snapshot.bidding.nextAmount], [T[1], 250, 300]);
await live.next((m) => m.snapshot?.bidding?.highest?.amount === 250);
assert.equal((await manual(T[1], 500, 250)).data.code, "ALREADY_LEADING");
assert.equal((await manual(T[2], 250, 250)).data.code, "BID_TOO_LOW");
assert.equal((await manual(T[2], 200, 250)).data.code, "BID_TOO_LOW");
r = await manual(T[2], 500, 250);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await manual(T[4], 1000, 500);
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.snapshot.bidding.nextAmount, 1100);
await live.next((m) => m.snapshot?.bidding?.highest?.amount === 1000);
ok("manual bids accepted: opening ₹250 (skipping ₹100–₹200), then ₹500 and ₹1,000 by other teams; the leader cannot raise itself; screens updated");

const mk = key();
const [m1, m2] = await Promise.all([manual(T[0], 1200, 1000, mk), manual(T[0], 1200, 1000, mk)]);
assert.ok(m1.status === 200 && m2.status === 200, JSON.stringify([m1.data, m2.data]));
assert.equal([m1, m2].filter((x) => x.data.duplicate).length, 1);
assert.equal(m1.data.bidId, m2.data.bidId);
assert.equal((await state()).bidding.bids.filter((b) => b.amount === 1200).length, 1);
ok("double-click on a manual bid → recorded once");

const race = await Promise.all([manual(T[1], 1500, 1200), manual(T[2], 1300, 1200)]);
assert.equal(race.filter((x) => x.status === 200).length, 1, "exactly one of two simultaneous manual bids");
assert.ok(race.every((x) => x.status === 200 || ["BID_CHANGED", "STATE_CHANGED"].includes(x.data.code)), JSON.stringify(race.map((x) => x.data.code)));
const raceWinner = race.find((x) => x.status === 200).data.snapshot.bidding.highest;
s = await state();
assert.deepEqual([s.bidding.highest.teamId, s.bidding.highest.amount], [raceWinner.teamId, raceWinner.amount]);
ok(`two simultaneous manual bids against the same ₹1,200 → only ${raceWinner.amount === 1500 ? "₹1,500" : "₹1,300"} accepted; the other refused (the bid had moved on)`);

const autoAmount = s.bidding.nextAmount;
r = await operator.cmd({ type: "bid", playerId: pm, teamId: T[4], amount: autoAmount, idempotencyKey: key() });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal((await operator.cmd({ type: "bid", playerId: pm, teamId: T[0], amount: r.data.snapshot.bidding.nextAmount, idempotencyKey: `manual-${key()}` })).data.code, "BAD_REQUEST");
const mine = (await admin.http("/api/auction/admin/detail")).data.bids.filter((b) => b.playerId === pm);
assert.deepEqual(mine.filter((b) => b.method === "LADDER").map((b) => b.amount), [autoAmount]);
assert.deepEqual(mine.filter((b) => b.method === "MANUAL").map((b) => b.amount).sort((a, b) => a - b), [250, 500, 1000, 1200, raceWinner.amount]);
assert.ok(mine.every((b) => b.adminId === operator.name && b.at && b.teamId));
ok("ladder bidding unchanged after manual bids; audit log marks each bid MANUAL or LADDER with admin, team and time; a ladder bid cannot pose as manual");

r = await operator.cmd({ type: "undoBid", bidId: r.data.snapshot.bidding.highest.bidId });
assert.deepEqual([r.data.snapshot.bidding.highest.teamId, r.data.snapshot.bidding.highest.amount], [raceWinner.teamId, raceWinner.amount]);
r = await operator.cmd({ type: "undoBid", bidId: r.data.snapshot.bidding.highest.bidId });
assert.deepEqual([r.data.snapshot.bidding.highest.teamId, r.data.snapshot.bidding.highest.amount, r.data.snapshot.bidding.nextAmount], [T[0], 1200, 1300]);
ok("undo last bid works for both: the ladder bid, then the manual race winner, are taken back; ₹1,200 (manual) leads again");

r = await manual(T[1], 1500, 1200);
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await sell(operator, r.data.snapshot);
assert.equal(r.status, 200, JSON.stringify(r.data));
s = r.data.snapshot;
const mb = s.teams.find((t) => t.id === T[1]);
assert.deepEqual([mb.spent, mb.remaining, mb.purchased, mb.slotsLeft], [1500, 3000, 1, 12]);
assert.equal(s.players.find((p) => p.id === pm).price, 1500);
await live.next((m) => m.snapshot?.lastEvent?.type === "PLAYER_SOLD" && m.snapshot.lastEvent.amount === 1500);
assert.equal((await manual(T[2], 1600, 1500)).data.code, "PLAYER_ALREADY_SOLD");
await verifyLedger("manual bids");
ok("SOLD at the manual bid ₹1,500: purse ₹3,000, 1/13, ledger consistent, screens notified; no bids on a sold player");

const pq = nextPlayer();
await operator.cmd({ type: "select", playerId: pq });
await operator.cmd({ type: "pause" });
assert.equal((await operator.cmd({ type: "manualBid", playerId: pq, teamId: T[1], amount: 500, expectedHighest: null, idempotencyKey: key() })).data.code, "AUCTION_NOT_ACTIVE");
await operator.cmd({ type: "resume" });
assert.equal((await operator.cmd({ type: "unsold", playerId: pq })).status, 200);
ok("manual bids refused while the auction is paused");

// ---- Super-admin corrections --------------------------------------------------------------
const saleP4 = (await admin.http("/api/auction/admin/detail")).data.sales.find((x) => x.playerId === p4 && !x.reversedAt);
const correct = (price, teamId = S2, reason = "Auctioneer confirmed the final bid", k = key()) => admin.cmd({ type: "correct", saleId: saleP4.saleId, teamId, price, reason, idempotencyKey: k });
assert.equal((await correct(175)).data.code, "PRICE_NOT_ON_LADDER");
assert.equal((await correct(650)).data.code, "PRICE_NOT_ON_LADDER");
r = await correct(200);
assert.equal(r.status, 200, JSON.stringify(r.data));
await verifyLedger("correction");
const fixed = r.data.saleId;
r = await admin.cmd({ type: "undo", saleId: fixed, reason: "Sale entered by mistake", idempotencyKey: key() });
assert.equal(r.status, 200);
assert.equal(r.data.snapshot.players.find((p) => p.id === p4).status, "UNSOLD");
r = await admin.cmd({ type: "reopen", playerId: p4, reason: "Back to the pool for round two", idempotencyKey: key() });
assert.equal(r.status, 200);
assert.equal(r.data.snapshot.players.find((p) => p.id === p4).status, "AVAILABLE");
({ d } = await verifyLedger("undo and reopen"));
assert.equal(d.corrections.length, 3);
ok("super admin: corrections stay on the ladder (₹175, ₹650 refused), price corrected, sale undone, player reopened — all in the audit log");

// ---- Completion -----------------------------------------------------------------------------
assert.equal((await admin.cmd({ type: "complete" })).data.code, "PLAYERS_UNSOLD");
assert.equal((await admin.cmd({ type: "complete", force: true, reason: "" })).data.code, "REASON_REQUIRED");
const p6 = nextPlayer();
await auctionPlayer(operator, p6, [[T[0], 100]]);
assert.equal((await admin.cmd({ type: "complete", force: true, reason: "Organisers closed the auction" })).data.code, "BIDS_OPEN");
s = await state();
await operator.cmd({ type: "undoBid", bidId: s.bidding.highest.bidId });
r = await admin.cmd({ type: "complete", force: true, reason: "Organisers closed the auction early" });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.snapshot.status, "COMPLETED");
d = (await admin.http("/api/auction/admin/detail")).data;
assert.ok(d.events.find((e) => e.type === "AUCTION_COMPLETED" && e.metadata?.forced === true && e.metadata?.reason === "Organisers closed the auction early"));
for (const body of [{ type: "select", playerId: order[90] }, { type: "bid", playerId: p6, teamId: T[1], amount: 100, idempotencyKey: key() }]) {
  assert.equal((await operator.cmd(body)).data.code, "AUCTION_NOT_ACTIVE");
}
assert.equal((await correct(250)).data.code, "AUCTION_CLOSED");
ok("not complete while players are unsold; early close needs a super admin, a reason and no open bids; recorded; then everything is locked");

// ---- Report and secrets -------------------------------------------------------------------
const csv = await admin.http("/api/auction/admin/report");
assert.equal(csv.status, 200);
assert.match(csv.type, /text\/csv/);
assert.ok(csv.data.includes("JAGGANATH WARRIORS") && csv.data.includes("Sudarshan Barik") && !/FPL|Fertilizer Premier/i.test(csv.data));
ok("CSV report (Victory Cup teams and icons) for admins only");

const publicPages = ["/", "/players", "/teams", "/teams/star-xi", "/tournament-info", "/auction/player-presentation", "/auction/team-squads", "/auction/auction-summary", "/api/auction/state"];
for (const path of publicPages) {
  const page = await pub.http(path);
  assert.equal(page.status, 200, path);
  const text = typeof page.data === "string" ? page.data : JSON.stringify(page.data);
  for (const secret of SECRETS) assert.ok(!text.includes(secret), `${path} leaks a password`);
  assert.ok(!/PRIVATE KEY|private_key|client_email|idempotency|AUCTION_SESSION|pbkdf2/i.test(text), `${path} leaks credentials or internals`);
  assert.ok(!text.includes(admin.name) && !text.includes(operator.name), `${path} leaks admin names`);
  assert.ok(!/Fertilizer Premier League|FPL Season 4/i.test(text), `${path} still shows FPL branding`);
}
ok(`${publicPages.length} public pages: no passwords, keys, admin names or FPL branding`);

live.ws.close();
console.log(`\nAll ${passed} checks passed.`);
process.exit(0);
