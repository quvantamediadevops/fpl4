/*
 * AuctionRoom Durable Object: the single writer for the auction.
 *
 * - Every command runs through one in-memory queue, so two admin requests can
 *   never interleave (a Durable Object alone does not guarantee that while it
 *   awaits D1).
 * - Each command is validated with rules.ts for a clear message, then written
 *   as one D1 batch (a transaction). The batch starts with a guard statement
 *   that re-checks the same rules inside the transaction and aborts it if they
 *   no longer hold, so the database never accepts an invalid state.
 * - After a successful write the snapshot is rebuilt from D1 and pushed to every
 *   connected screen over WebSockets (hibernation API: idle sockets cost nothing).
 */
import { teams as configTeams } from "../config/tournament";
import { TOURNAMENT_ID, victoryCupRules } from "../config/victory-cup";
import { VICTORY_PHOTO_FRAMING } from "../config/victory-cup-photo-framing";
import type { PlayerRole } from "../types/player";
import type { AuctionEnv, D1Database, D1PreparedStatement, DurableObjectState } from "./cf";
import {
  checkBid,
  checkManualBid,
  checkCompletion,
  checkCorrection,
  checkSale,
  checkSelect,
  checkUnsold,
  correctionAction,
  correctionLedger,
  checkStart,
  describeRejection,
  describeTransition,
  nextBid,
  teamPosition,
  transitionTarget,
  type AuctionPlayerStatus,
  type AuctionRules,
  type AuctionStatus,
  type CompletionInput,
  validReason,
  validRules,
} from "./rules";
import {
  BACKUP_ID,
  REQUEST_ID,
  RESET_BACKUPS_KEPT,
  RESET_COOLDOWN_MS,
  RESET_MAX_PER_HOUR,
  phraseMatches,
  superAdminNames,
  type ResetBackupInfo,
  type ResetEnvironment,
  type ResetInfo,
  type ResetOutcome,
} from "./reset";
import type {
  AuctionAdminDetail,
  AuctionBidView,
  AuctionCommand,
  AuctionEventView,
  AuctionSnapshot,
  AuctionTeamView,
  CommandResult,
  CorrectionKind,
  ResetRequest,
} from "./types";

declare const WebSocketPair: { new (): { 0: WebSocket; 1: WebSocket } };

const MAX_SOCKETS = 400;
const RATE_WINDOW_MS = 10_000;
const RATE_LIMIT = 40; // commands per admin per window (a person needs far fewer)
const PRESENTER_EVENTS = [
  "PLAYER_SELECTED",
  "PLAYER_SOLD",
  "PLAYER_UNSOLD",
  "SALE_REVERSED",
  "SALE_CORRECTED",
  "PLAYER_REOPENED",
  "AUCTION_STARTED",
  "AUCTION_PAUSED",
  "AUCTION_RESUMED",
  "AUCTION_COMPLETED",
];
/** Sold / unsold / correction announcements shown on the public screens. */
const ACTIVITY_EVENTS = ["PLAYER_SOLD", "PLAYER_UNSOLD", "SALE_REVERSED", "SALE_CORRECTED", "PLAYER_REOPENED"];
/** Lifecycle, pool and corrections: super-admins only. Auctioneers run the bidding (select, bid, sell, unsold, pause, resume). */
const SUPER_ONLY = new Set<AuctionCommand["type"]>(["loadPool", "start", "complete", "correct", "undo", "reopen"]);
const KEY = /^[A-Za-z0-9-]{16,64}$/;
/** Stored before a manual bid's request key: the key is immutable, so every bid keeps its method in the audit log. */
const MANUAL_KEY = "manual-";

const now = () => new Date().toISOString();
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? null : String(v));
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const MAINTENANCE = { ok: false, code: "MAINTENANCE", message: "The auction is being reset. Wait a moment, then reload." } as const;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

class CommandError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** First statement of every write batch: aborts the transaction unless `condition` holds. */
function guard(db: D1Database, condition: string, ...params: unknown[]): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO auction_settings (id, team_budget, players_per_team, minimum_bid, maximum_bid, created_at, updated_at)
       SELECT 1, 1, 1, 1, 1, '', '' WHERE NOT COALESCE((${condition}), 0)`,
    )
    .bind(...params);
}

const S = (col: string) => `(SELECT ${col} FROM auction_settings WHERE id = 1)`;
const LIVE_COUNT = (team: string) => `(SELECT COUNT(*) FROM auction_sales WHERE team_id = ${team} AND reversed_at IS NULL)`;
const LIVE_SPENT = (team: string) => `(SELECT COALESCE(SUM(sold_price), 0) FROM auction_sales WHERE team_id = ${team} AND reversed_at IS NULL)`;
/** The open lot's live bids (the lot is the bidding round of the player on screen). */
const LOT = S("current_lot_id");
const LIVE_BIDS = `(SELECT COUNT(*) FROM auction_bids WHERE lot_id = ${LOT} AND retracted_at IS NULL)`;
const TOP_AMOUNT = `(SELECT MAX(amount) FROM auction_bids WHERE lot_id = ${LOT} AND retracted_at IS NULL)`;
const TOP_TEAM = `(SELECT team_id FROM auction_bids WHERE lot_id = ${LOT} AND retracted_at IS NULL ORDER BY amount DESC LIMIT 1)`;
const TOP_BID = `(SELECT id FROM auction_bids WHERE lot_id = ${LOT} AND retracted_at IS NULL ORDER BY amount DESC LIMIT 1)`;
/** SQL twin of rules.onLadder, using the rules stored in the database. */
const ON_LADDER = (x: string) =>
  `(${x} >= ${S("minimum_bid")} AND ((${x} <= ${S("bid_increment_threshold")} AND (${x} - ${S("minimum_bid")}) % ${S("bid_increment_small")} = 0)
    OR (${x} > ${S("bid_increment_threshold")} AND (${x} - ${S("bid_increment_threshold")}) % ${S("bid_increment_large")} = 0)))`;
/** SQL twin of rules.nextBid for the open lot: the player's base price first, then one ladder step. */
const NEXT_BID = (player: string) =>
  `(CASE WHEN ${TOP_AMOUNT} IS NULL THEN (SELECT base_price FROM auction_players WHERE player_id = ${player})
         WHEN ${TOP_AMOUNT} < ${S("bid_increment_threshold")} THEN ${TOP_AMOUNT} + ${S("bid_increment_small")}
         ELSE ${TOP_AMOUNT} + ${S("bid_increment_large")} END)`;
/** The team has an open slot and can pay `price` while keeping the base price for each other open slot. */
const AFFORDABLE = (team: string, price: string) =>
  `${LIVE_COUNT(team)} < ${S("players_per_team")}
   AND ${price} <= (SELECT initial_budget FROM auction_teams WHERE id = ${team}) - ${LIVE_SPENT(team)}
                   - (${S("players_per_team")} - 1 - ${LIVE_COUNT(team)}) * ${S("minimum_bid")}`;

export class AuctionRoom {
  private snapshot: AuctionSnapshot | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private rate = new Map<string, number[]>();
  /** Set from the moment a reset is accepted until it has finished: every other command is refused, not queued. */
  private resetting = false;

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: AuctionEnv,
  ) {}

  private get db() {
    return this.env.AUCTION_DB;
  }

  /** Runs `fn` after every earlier command has finished. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      switch (url.pathname) {
        case "/live":
          return this.acceptSocket(request);
        case "/state":
          return Response.json(await this.serial(() => this.getSnapshot()));
        case "/admin-detail":
          return Response.json(await this.adminDetail());
        case "/command": {
          if (request.method !== "POST") return new Response(null, { status: 405 });
          const { adminId, command } = (await request.json()) as { adminId: string; command: AuctionCommand };
          if (this.resetting) return Response.json(MAINTENANCE, { status: 409 });
          const result = await this.serial(() => this.execute(adminId, command));
          return Response.json(result, { status: result.ok ? 200 : 409 });
        }
        case "/reset": {
          if (request.method !== "POST") return new Response(null, { status: 405 });
          const { adminId, reset } = (await request.json()) as { adminId: string; reset: ResetRequest };
          // Checked and set synchronously after the body is read: a second reset arriving while one runs is refused.
          if (this.resetting) return Response.json({ ok: false, code: "RESET_IN_PROGRESS", message: "A reset is already running. Wait for it to finish." }, { status: 409 });
          this.resetting = true;
          try {
            const result = await this.serial(() => this.reset(adminId, reset));
            return Response.json(result, { status: result.ok ? 200 : 409 });
          } finally {
            this.resetting = false;
          }
        }
        case "/reset-info":
          return Response.json(await this.resetInfo(url.searchParams.get("environment") === "LOCAL" ? "LOCAL" : "PRODUCTION"));
        case "/reset-backup": {
          const id = url.searchParams.get("id") ?? "";
          const text = BACKUP_ID.test(id) ? this.readBackup(id) : null;
          return text === null ? new Response(null, { status: 404 }) : new Response(text, { headers: { "Content-Type": "application/json; charset=utf-8" } });
        }
        default:
          return new Response(null, { status: 404 });
      }
    } catch (error) {
      console.error("[auction] room error", error instanceof Error ? error.message : error);
      return Response.json({ ok: false, code: "INTERNAL", message: "The auction server could not complete the request." }, { status: 500 });
    }
  }

  // ---- WebSockets ---------------------------------------------------------

  private async acceptSocket(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    if (this.state.getWebSockets().length >= MAX_SOCKETS) return new Response("Too many connections", { status: 503 });
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    const snapshot = await this.serial(() => this.getSnapshot());
    server.send(JSON.stringify({ type: "state", snapshot }));
    return new Response(null, { status: 101, webSocket: client } as ResponseInit & { webSocket: WebSocket });
  }

  // Screens are read-only: the only message accepted is a heartbeat.
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (message === "ping") ws.send("pong");
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code, "closing");
    } catch {
      /* already closed */
    }
  }

  async webSocketError() {}

  private broadcast(snapshot: AuctionSnapshot, type: "state" | "reset" = "state") {
    const message = JSON.stringify({ type, snapshot });
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.send(message);
      } catch {
        /* a dead socket is cleaned up by the runtime */
      }
    }
  }

  // ---- Snapshot -----------------------------------------------------------

  /** Victory Cup photos come from the Victory Cup sheet's photo route (same Google Drive integration). */
  private photo(key: string | null): string | null {
    return key && this.env.PLAYER_PHOTOS === "on" ? `/api/victory-cup/photos/${key}` : null;
  }

  private async getSnapshot(): Promise<AuctionSnapshot> {
    if (!this.snapshot) this.snapshot = await this.buildSnapshot();
    return this.snapshot;
  }

  private async buildSnapshot(): Promise<AuctionSnapshot> {
    const [settingsR, teamsR, iconsR, playersR, ledgerR, recentR, eventR, resetR, bidsR, activityR] = await this.db.batch([
      this.db.prepare("SELECT * FROM auction_settings WHERE id = 1"),
      this.db.prepare("SELECT id, team_name, initial_budget, sort_order FROM auction_teams ORDER BY sort_order"),
      this.db.prepare("SELECT team_id, icon_name FROM auction_icons"),
      this.db.prepare("SELECT * FROM auction_players ORDER BY sheet_order"),
      this.db.prepare("SELECT team_id, COUNT(*) AS n, SUM(sold_price) AS spent FROM auction_sales WHERE reversed_at IS NULL GROUP BY team_id"),
      this.db.prepare("SELECT id, player_id, team_id, sold_price, confirmed_at FROM auction_sales WHERE reversed_at IS NULL ORDER BY confirmed_at DESC, rowid DESC LIMIT 10"),
      this.db
        .prepare(`SELECT event_id, event_type, player_id, team_id, amount, timestamp FROM auction_events WHERE event_type IN (${PRESENTER_EVENTS.map(() => "?").join(",")}) ORDER BY event_id DESC LIMIT 1`)
        .bind(...PRESENTER_EVENTS),
      this.db.prepare("SELECT COUNT(*) AS n FROM auction_admin_audit WHERE action = 'AUCTION_RESET' AND phase = 'COMPLETED'"),
      this.db.prepare(`SELECT id, team_id, amount, created_at FROM auction_bids WHERE lot_id = ${LOT} AND retracted_at IS NULL ORDER BY amount DESC LIMIT 25`),
      this.db
        .prepare(`SELECT event_id, event_type, player_id, team_id, amount, timestamp FROM auction_events WHERE event_type IN (${ACTIVITY_EVENTS.map(() => "?").join(",")}) ORDER BY event_id DESC LIMIT 8`)
        .bind(...ACTIVITY_EVENTS),
    ]);

    const s = settingsR?.results[0];
    if (!s) throw new Error("auction_settings row missing; apply migrations");
    // Rules are written with the pool; until a pool is loaded, screens show the tournament's configured rules.
    const dbTeams = teamsR?.results ?? [];
    const rules: AuctionRules = dbTeams.length
      ? {
          teamBudget: num(s.team_budget),
          playersPerTeam: num(s.players_per_team),
          minimumBid: num(s.minimum_bid),
          maximumBid: num(s.maximum_bid),
          bidIncrementSmall: num(s.bid_increment_small),
          bidIncrementLarge: num(s.bid_increment_large),
          bidIncrementThreshold: num(s.bid_increment_threshold),
        }
      : { ...victoryCupRules };

    const players = (playersR?.results ?? []).map((p) => ({
      id: String(p.player_id),
      key: String(p.photo_key),
      name: String(p.name),
      role: (str(p.role) as PlayerRole | null) ?? null,
      photo: this.photo(str(p.photo_key)),
      framing: this.photo(str(p.photo_key)) ? VICTORY_PHOTO_FRAMING[String(p.photo_key)] : undefined,
      basePrice: num(p.base_price),
      status: String(p.status) as AuctionPlayerStatus,
      teamId: str(p.winning_team_id),
      price: p.sold_price == null ? null : num(p.sold_price),
      soldAt: str(p.sold_at),
      unsoldCount: num(p.unsold_count),
      order: num(p.sheet_order),
    }));

    const ledger = new Map((ledgerR?.results ?? []).map((r) => [String(r.team_id), { purchased: num(r.n), spent: num(r.spent) }]));
    const icons = new Map((iconsR?.results ?? []).map((r) => [String(r.team_id), { name: String(r.icon_name) }]));

    // Before the pool is loaded the team table is empty: show the official teams with untouched budgets.
    const teamRows = dbTeams.length
      ? dbTeams.map((t) => ({ id: String(t.id), name: String(t.team_name), initialBudget: num(t.initial_budget) }))
      : configTeams.map((t) => ({ id: t.slug, name: t.name, initialBudget: rules.teamBudget }));

    const teams: AuctionTeamView[] = teamRows.map((t) => {
      const cfg = configTeams.find((c) => c.slug === t.id);
      const l = ledger.get(t.id) ?? { purchased: 0, spent: 0 };
      const pos = teamPosition(rules, { initialBudget: t.initialBudget, ...l });
      const icon = icons.get(t.id) ?? (cfg && !dbTeams.length ? { name: cfg.icon } : null);
      return {
        id: t.id,
        // Display names follow the tournament config; the database keeps the name the pool was loaded with.
        name: cfg?.name ?? t.name,
        short: cfg?.short ?? t.name,
        monogram: cfg?.monogram ?? t.name.slice(0, 3),
        logo: cfg?.logo ?? "",
        owner: cfg?.owner ?? "",
        coOwner: cfg?.coOwner ?? null,
        initialBudget: t.initialBudget,
        spent: pos.spent,
        remaining: pos.remaining,
        purchased: pos.purchased,
        slotsLeft: pos.slotsLeft,
        reserve: pos.reserve,
        maxNextPrice: pos.maxNextPrice,
        icon: icon ? { name: icon.name } : null,
        players: players
          .filter((p) => p.status === "SOLD" && p.teamId === t.id)
          .sort((a, b) => (a.soldAt ?? "").localeCompare(b.soldAt ?? ""))
          .map((p) => ({ playerId: p.id, name: p.name, role: p.role, price: p.price ?? 0, photo: p.photo, framing: p.framing })),
      };
    });

    const eventView = (e: Record<string, unknown>): AuctionEventView => ({
      id: num(e.event_id),
      type: String(e.event_type) as AuctionEventView["type"],
      playerId: str(e.player_id),
      teamId: str(e.team_id),
      amount: e.amount == null ? null : num(e.amount),
      at: String(e.timestamp),
    });
    const e = eventR?.results[0];
    const lastEvent = e ? eventView(e) : null;

    const sold = players.filter((p) => p.status === "SOLD").length;
    const unsold = players.filter((p) => p.status === "UNSOLD").length;
    const spent = teams.reduce((a, t) => a + t.spent, 0);
    const budget = teams.reduce((a, t) => a + t.initialBudget, 0);
    const iconCount = teams.filter((t) => t.icon).length;

    // Bidding on the player on screen. Bids only ever rise, so highest amount first is newest first.
    const currentPlayerId = str(s.current_player_id);
    const current = currentPlayerId ? players.find((p) => p.id === currentPlayerId) : undefined;
    const lotId = str(s.current_lot_id);
    const bids: AuctionBidView[] = (bidsR?.results ?? []).map((b) => ({ bidId: String(b.id), teamId: String(b.team_id), amount: num(b.amount), at: String(b.created_at) }));
    const open = num(s.lot_open) === 1 && !!lotId && !!current && current.status !== "SOLD";
    const highest = bids[0] ?? null;

    return {
      version: num(s.version),
      status: String(s.status) as AuctionStatus,
      tournament: String(s.tournament),
      rules,
      teams,
      players: players.map(({ id, name, role, photo, framing, basePrice, status, teamId, price, unsoldCount, order }) => ({ id, name, role, photo, framing, basePrice, status, teamId, price, unsoldCount, order })),
      currentPlayerId,
      bidding: {
        lotId,
        lotNumber: num(s.lot_number),
        playerId: current?.id ?? null,
        open,
        highest,
        nextAmount: open && current ? nextBid(rules, highest?.amount ?? null, current.basePrice) : null,
        bids,
      },
      recent: (recentR?.results ?? []).map((r) => ({ saleId: String(r.id), playerId: String(r.player_id), teamId: String(r.team_id), price: num(r.sold_price), at: String(r.confirmed_at) })),
      activity: (activityR?.results ?? []).map(eventView),
      lastEvent,
      counts: {
        pool: players.length,
        sold,
        available: players.length - sold - unsold,
        unsold,
        spent,
        combinedRemaining: budget - spent,
        filledSlots: sold,
        totalSlots: teams.length * rules.playersPerTeam,
        icons: iconCount,
        squadMembers: sold + iconCount,
        squadCapacity: teams.length * (rules.playersPerTeam + 1),
      },
      updatedAt: String(s.updated_at),
      resetEpoch: num(resetR?.results[0]?.n),
    };
  }

  private async adminDetail(): Promise<AuctionAdminDetail> {
    const [eventsR, salesR, correctionsR, bidsR] = await this.db.batch([
      this.db.prepare("SELECT * FROM auction_events ORDER BY event_id DESC LIMIT 120"),
      this.db.prepare("SELECT * FROM auction_sales ORDER BY confirmed_at DESC, rowid DESC"),
      this.db.prepare("SELECT * FROM auction_corrections ORDER BY created_at DESC, rowid DESC"),
      this.db.prepare("SELECT * FROM auction_bids ORDER BY created_at DESC, rowid DESC LIMIT 400"),
    ]);
    return {
      events: (eventsR?.results ?? []).map((e) => ({
        id: num(e.event_id),
        type: String(e.event_type) as AuctionEventView["type"],
        playerId: str(e.player_id),
        teamId: str(e.team_id),
        amount: e.amount == null ? null : num(e.amount),
        at: String(e.timestamp),
        adminId: String(e.admin_id),
        metadata: e.metadata ? (JSON.parse(String(e.metadata)) as Record<string, unknown>) : null,
      })),
      sales: (salesR?.results ?? []).map((r) => ({
        saleId: String(r.id),
        playerId: String(r.player_id),
        teamId: String(r.team_id),
        price: num(r.sold_price),
        at: String(r.confirmed_at),
        adminId: String(r.admin_id),
        lotNumber: r.lot_number == null ? null : num(r.lot_number),
        reversedAt: str(r.reversed_at),
        reversedBy: str(r.reversed_by),
        reversalReason: str(r.reversal_reason),
      })),
      corrections: (correctionsR?.results ?? []).map((c) => ({
        id: String(c.id),
        action: String(c.action) as CorrectionKind,
        playerId: String(c.player_id),
        originalSaleId: str(c.original_sale_id),
        replacementSaleId: str(c.replacement_sale_id),
        fromTeamId: str(c.from_team_id),
        toTeamId: str(c.to_team_id),
        fromPrice: c.from_price == null ? null : num(c.from_price),
        toPrice: c.to_price == null ? null : num(c.to_price),
        reason: String(c.reason),
        adminId: String(c.admin_id),
        at: String(c.created_at),
      })),
      bids: (bidsR?.results ?? []).map((b) => ({
        bidId: String(b.id),
        lotId: String(b.lot_id),
        playerId: String(b.player_id),
        teamId: String(b.team_id),
        amount: num(b.amount),
        at: String(b.created_at),
        adminId: String(b.admin_id),
        method: String(b.idempotency_key).startsWith(MANUAL_KEY) ? ("MANUAL" as const) : ("LADDER" as const),
        retractedAt: str(b.retracted_at),
        retractedBy: str(b.retracted_by),
      })),
    };
  }

  /** A correction with this key already ran: same request → report its outcome; different request → refuse. */
  private async priorCorrection(key: string, expect: { action: CorrectionKind[]; playerId?: string; saleId?: string; teamId?: string; price?: number }) {
    const prior = await this.db.prepare("SELECT * FROM auction_corrections WHERE idempotency_key = ?1").bind(key).first();
    if (!prior) return null;
    const same =
      expect.action.includes(String(prior.action) as CorrectionKind) &&
      (expect.playerId === undefined || prior.player_id === expect.playerId) &&
      (expect.saleId === undefined || prior.original_sale_id === expect.saleId) &&
      (expect.teamId === undefined || prior.to_team_id === expect.teamId) &&
      (expect.price === undefined || num(prior.to_price) === expect.price);
    if (!same) throw new CommandError("IDEMPOTENCY_CONFLICT", "This confirmation was already used for a different correction. Reload and try again.");
    return { saleId: str(prior.replacement_sale_id) ?? str(prior.original_sale_id) ?? undefined, duplicate: true };
  }

  private correctionRow(fields: {
    action: CorrectionKind;
    playerId: string;
    originalSaleId?: string | null;
    replacementSaleId?: string | null;
    fromTeamId?: string | null;
    toTeamId?: string | null;
    fromPrice?: number | null;
    toPrice?: number | null;
    reason: string;
    adminId: string;
    at: string;
    key: string;
  }) {
    return this.db
      .prepare(
        `INSERT INTO auction_corrections (id, action, player_id, original_sale_id, replacement_sale_id, from_team_id, to_team_id, from_price, to_price, reason, admin_id, created_at, idempotency_key)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
      )
      .bind(
        crypto.randomUUID(),
        fields.action,
        fields.playerId,
        fields.originalSaleId ?? null,
        fields.replacementSaleId ?? null,
        fields.fromTeamId ?? null,
        fields.toTeamId ?? null,
        fields.fromPrice ?? null,
        fields.toPrice ?? null,
        fields.reason,
        fields.adminId,
        fields.at,
        fields.key,
      );
  }

  // ---- Commands -----------------------------------------------------------

  private limited(adminId: string): boolean {
    const t = Date.now();
    const hits = (this.rate.get(adminId) ?? []).filter((x) => t - x < RATE_WINDOW_MS);
    hits.push(t);
    this.rate.set(adminId, hits);
    return hits.length > RATE_LIMIT;
  }

  private async execute(adminId: string, command: AuctionCommand): Promise<CommandResult> {
    // Re-checked here (the API route checks too): an auctioneer cannot change the lifecycle, the pool or past sales.
    if (SUPER_ONLY.has(command.type) && !this.isSuperAdmin(adminId)) return { ok: false, code: "FORBIDDEN", message: "Only a super admin can do this." };
    if (this.limited(adminId)) return { ok: false, code: "RATE_LIMITED", message: "Too many actions in a short time. Wait a few seconds." };
    try {
      const before = await this.getSnapshot();
      const extra = await this.apply(adminId, command, before);
      this.snapshot = await this.buildSnapshot();
      this.broadcast(this.snapshot);
      return { ok: true, snapshot: this.snapshot, ...extra };
    } catch (error) {
      // Anything unexpected (including a guard abort) may mean our view was stale: reload from D1.
      this.snapshot = await this.buildSnapshot().catch(() => null);
      if (error instanceof CommandError) return { ok: false, code: error.code, message: error.message, snapshot: this.snapshot ?? undefined };
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE|PRIMARY KEY|constraint/i.test(message)) {
        return { ok: false, code: "STATE_CHANGED", message: "The auction changed while this action was running. Nothing was saved; check the screen and try again.", snapshot: this.snapshot ?? undefined };
      }
      throw error;
    }
  }

  // ---- HARD RESET ----------------------------------------------------------
  //
  // Order (all inside the command queue, with every other command refused meanwhile):
  //   1. validate (super-admin, exact phrase, acknowledgement, request id, cooldown, hourly cap)
  //   2. audit STARTED
  //   3. verified backup of every auction table into this object's private SQLite storage
  //      (read back and checked by SHA-256 and row counts); any failure aborts before anything is deleted
  //   4. ONE D1 batch (a single transaction): guard row, delete corrections -> bids -> sales -> events
  //      (foreign-key order), players back to AVAILABLE, settings back to NOT_STARTED,
  //      guard row removed, audit COMPLETED. Either all of it commits or none of it does.
  //   5. rebuild the snapshot from D1 and broadcast AUCTION_RESET to every screen
  // Teams, icons, the player pool, rules, sessions, login throttling and migrations are not touched.
  // The version keeps increasing (screens ignore older versions), and event ids continue.

  private isSuperAdmin(adminId: string) {
    return superAdminNames(this.env.AUCTION_SUPER_ADMINS).has(adminId.toLowerCase());
  }

  private async databaseRef(): Promise<string> {
    const row = await this.db.prepare("SELECT created_at FROM auction_settings WHERE id = 1").first<{ created_at: string }>();
    return `AUCTION_DB#${(await sha256Hex(`fpl-auction|${row?.created_at ?? ""}`)).slice(0, 12)}`;
  }

  private audit(phase: "STARTED" | "COMPLETED" | "FAILED", f: { requestId: string; adminId: string; environment: ResetEnvironment; database: string; at: string; backup?: ResetBackupInfo | null; detail?: unknown }) {
    return this.db
      .prepare(
        `INSERT INTO auction_admin_audit (request_id, action, phase, admin_id, environment, database_ref, backup_ref, backup_sha256, backup_bytes, detail, created_at)
         VALUES (?1, 'AUCTION_RESET', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      )
      .bind(f.requestId, phase, f.adminId, f.environment, f.database, f.backup?.id ?? null, f.backup?.sha256 ?? null, f.backup?.bytes ?? null, f.detail === undefined ? null : JSON.stringify(f.detail), f.at);
  }

  private async reset(adminId: string, req: ResetRequest): Promise<CommandResult> {
    const fail = (code: string, message: string, backup?: ResetBackupInfo): CommandResult => ({ ok: false, code, message, snapshot: this.snapshot ?? undefined, ...(backup ? { backup } : {}) });
    // Re-checked here (the API route checks too): never trust a single layer for a destructive action.
    if (!this.isSuperAdmin(adminId)) return fail("FORBIDDEN", "Only a super-admin can reset the auction.");
    if (req.acknowledged !== true) return fail("CONFIRMATION_REQUIRED", "Tick the confirmation box first.");
    if (!phraseMatches(req.phrase)) return fail("PHRASE_MISMATCH", "The confirmation phrase does not match exactly.");
    if (typeof req.requestId !== "string" || !REQUEST_ID.test(req.requestId)) return fail("BAD_REQUEST", "Invalid reset request.");
    const environment: ResetEnvironment = req.environment === "LOCAL" ? "LOCAL" : "PRODUCTION";
    if (this.limited(adminId)) return fail("RATE_LIMITED", "Too many actions in a short time. Wait a few seconds.");

    // Idempotency: the same request id never resets twice.
    const prior = await this.db.prepare("SELECT phase, detail FROM auction_admin_audit WHERE request_id = ?1 ORDER BY id DESC").bind(req.requestId).all<{ phase: string; detail: string | null }>();
    const done = prior.results.find((r) => r.phase === "COMPLETED");
    if (done) {
      this.snapshot = await this.buildSnapshot();
      return { ok: true, snapshot: this.snapshot, duplicate: true, reset: JSON.parse(done.detail ?? "null") as ResetOutcome };
    }
    if (prior.results.length) return fail("DUPLICATE_REQUEST", "This reset request was already used. Start a new reset.");

    const now = Date.now();
    const recent = await this.db
      .prepare("SELECT MAX(created_at) AS last, COUNT(*) AS n FROM auction_admin_audit WHERE action = 'AUCTION_RESET' AND phase = 'STARTED' AND created_at > ?1")
      .bind(new Date(now - 3_600_000).toISOString())
      .first<{ last: string | null; n: number }>();
    if (recent?.last && now - Date.parse(recent.last) < RESET_COOLDOWN_MS) return fail("RESET_COOLDOWN", "A reset was just attempted. Wait a few seconds before trying again.");
    if (num(recent?.n) >= RESET_MAX_PER_HOUR) return fail("RATE_LIMITED", "Too many reset attempts in the last hour.");

    const database = await this.databaseRef();
    const startedAt = new Date().toISOString();
    const base = { requestId: req.requestId, adminId, environment, database };
    await this.audit("STARTED", { ...base, at: startedAt }).run();
    console.log(`[auction] RESET STARTED request=${req.requestId} admin=${adminId} env=${environment} db=${database}`);
    const fault = environment === "LOCAL" ? this.env.AUCTION_RESET_FAULT : undefined;

    let backup: ResetBackupInfo;
    try {
      backup = await this.createVerifiedBackup({ requestId: req.requestId, adminId, environment, database, at: startedAt, fault });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.audit("FAILED", { ...base, at: new Date().toISOString(), detail: { stage: "backup", error: message } }).run().catch(() => {});
      console.error(`[auction] RESET ABORTED (backup) request=${req.requestId}: ${message}`);
      return fail("BACKUP_FAILED", "The backup could not be created and verified, so nothing was reset. The auction is unchanged.");
    }

    const completedAt = new Date().toISOString();
    const outcome: ResetOutcome = { requestId: req.requestId, completedAt, backup };
    const db = this.db;
    const statements = [
      db.prepare("INSERT INTO auction_reset_guard (id, request_id) VALUES (1, ?1)").bind(req.requestId),
      db.prepare("DELETE FROM auction_corrections"),
      db.prepare("DELETE FROM auction_bids"),
      db.prepare("DELETE FROM auction_sales"),
      db.prepare("DELETE FROM auction_events"),
      db.prepare("UPDATE auction_players SET status = 'AVAILABLE', winning_team_id = NULL, sold_price = NULL, sold_at = NULL, unsold_count = 0"),
      db
        .prepare("UPDATE auction_settings SET status = 'NOT_STARTED', current_player_id = NULL, current_lot_id = NULL, lot_open = 0, lot_number = 0, version = version + 1, updated_at = ?1 WHERE id = 1")
        .bind(completedAt),
      // Local test only: a statement that fails after the deletes, to prove the whole batch rolls back.
      ...(fault === "database" ? [db.prepare("INSERT INTO auction_reset_guard (id, request_id) VALUES (1, ?1)").bind(req.requestId)] : []),
      db.prepare("DELETE FROM auction_reset_guard"),
      this.audit("COMPLETED", { ...base, at: completedAt, backup, detail: outcome }),
    ];
    try {
      await db.batch(statements);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.audit("FAILED", { ...base, at: new Date().toISOString(), backup, detail: { stage: "database", error: message } }).run().catch(() => {});
      this.snapshot = await this.buildSnapshot().catch(() => null);
      console.error(`[auction] RESET FAILED (database, rolled back) request=${req.requestId}: ${message}`);
      return fail("RESET_FAILED", `The database rejected the reset, so nothing was changed (the transaction was rolled back). Backup ${backup.id} is kept.`, backup);
    }

    this.snapshot = await this.buildSnapshot();
    this.broadcast(this.snapshot, "reset");
    console.log(`[auction] RESET COMPLETED request=${req.requestId} admin=${adminId} env=${environment} db=${database} backup=${backup.id}`);
    return { ok: true, snapshot: this.snapshot, reset: outcome };
  }

  // ---- Backups (private Durable Object storage; never served publicly) -------

  private backupTables() {
    const sql = this.state.storage.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS reset_backups (
      id TEXT PRIMARY KEY, created_at TEXT NOT NULL, request_id TEXT NOT NULL, admin_id TEXT NOT NULL,
      environment TEXT NOT NULL, database_ref TEXT NOT NULL, bytes INTEGER NOT NULL, sha256 TEXT NOT NULL,
      rows TEXT NOT NULL, chunks INTEGER NOT NULL)`);
    sql.exec("CREATE TABLE IF NOT EXISTS reset_backup_chunks (backup_id TEXT NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (backup_id, n))");
    return sql;
  }

  private async createVerifiedBackup(f: { requestId: string; adminId: string; environment: ResetEnvironment; database: string; at: string; fault?: string }): Promise<ResetBackupInfo> {
    const tables = ["auction_settings", "auction_teams", "auction_icons", "auction_players", "auction_sales", "auction_bids", "auction_events", "auction_corrections"] as const;
    // One batch = one consistent read; nothing else can write meanwhile (we hold the command queue).
    const results = await this.db.batch([
      ...tables.map((t) => this.db.prepare(`SELECT * FROM ${t} ORDER BY rowid`)),
      this.db.prepare("SELECT name, applied_at FROM d1_migrations ORDER BY id"),
    ]);
    const data: Record<string, unknown[]> = {};
    const rows: Record<string, number> = {};
    tables.forEach((t, i) => {
      data[t] = results[i]?.results ?? [];
      rows[t] = data[t].length;
    });
    const json = JSON.stringify({
      format: "auction-backup/2",
      createdAt: f.at,
      requestId: f.requestId,
      adminId: f.adminId,
      environment: f.environment,
      database: f.database,
      migrations: results[tables.length]?.results ?? [],
      tables: data,
    });
    const sha256 = await sha256Hex(json);
    const bytes = new TextEncoder().encode(json).length;
    const id = `bk-${f.at.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}-${sha256.slice(0, 8)}`;
    const CHUNK = 400_000; // characters; well under the 2 MB row limit
    const parts: string[] = [];
    for (let i = 0; i < json.length; i += CHUNK) parts.push(json.slice(i, i + CHUNK));

    const sql = this.backupTables();
    this.state.storage.transactionSync(() => {
      sql.exec(
        "INSERT INTO reset_backups (id, created_at, request_id, admin_id, environment, database_ref, bytes, sha256, rows, chunks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, f.at, f.requestId, f.adminId, f.environment, f.database, bytes, sha256, JSON.stringify(rows), parts.length,
      );
      parts.forEach((p, n) => sql.exec("INSERT INTO reset_backup_chunks (backup_id, n, data) VALUES (?, ?, ?)", id, n, p));
    });

    // Verify by reading it back: same hash, parses, same row counts.
    const restored = this.readBackup(id);
    if (f.fault === "backup") throw new Error("injected backup fault (local test)");
    if (restored === null || (await sha256Hex(restored)) !== sha256) throw new Error("backup verification failed: checksum mismatch");
    const parsed = JSON.parse(restored) as { tables: Record<string, unknown[]> };
    for (const t of tables) if ((parsed.tables[t]?.length ?? -1) !== rows[t]) throw new Error(`backup verification failed: ${t} row count`);

    // Keep the newest backups only.
    sql.exec(`DELETE FROM reset_backup_chunks WHERE backup_id IN (SELECT id FROM reset_backups ORDER BY created_at DESC LIMIT -1 OFFSET ${RESET_BACKUPS_KEPT})`);
    sql.exec(`DELETE FROM reset_backups WHERE id IN (SELECT id FROM reset_backups ORDER BY created_at DESC LIMIT -1 OFFSET ${RESET_BACKUPS_KEPT})`);

    return { id, createdAt: f.at, bytes, sha256, rows, environment: f.environment, database: f.database, restorePoint: f.at };
  }

  private readBackup(id: string): string | null {
    const sql = this.backupTables();
    const meta = sql.exec<{ chunks: number }>("SELECT chunks FROM reset_backups WHERE id = ?", id).toArray()[0];
    if (!meta) return null;
    const parts = sql.exec<{ data: string }>("SELECT data FROM reset_backup_chunks WHERE backup_id = ? ORDER BY n", id).toArray();
    return parts.length === Number(meta.chunks) ? parts.map((p) => p.data).join("") : null;
  }

  private async resetInfo(environment: ResetEnvironment): Promise<ResetInfo> {
    const last = await this.db
      .prepare("SELECT created_at, admin_id, request_id, backup_ref FROM auction_admin_audit WHERE action = 'AUCTION_RESET' AND phase = 'COMPLETED' ORDER BY id DESC LIMIT 1")
      .first<{ created_at: string; admin_id: string; request_id: string; backup_ref: string | null }>();
    const backups = this.backupTables()
      .exec<{ id: string; created_at: string; bytes: number; sha256: string }>("SELECT id, created_at, bytes, sha256 FROM reset_backups ORDER BY created_at DESC LIMIT 5")
      .toArray()
      .map((b) => ({ id: b.id, createdAt: b.created_at, bytes: num(b.bytes), sha256: b.sha256 }));
    return {
      environment,
      database: await this.databaseRef(),
      lastReset: last ? { at: last.created_at, adminId: last.admin_id, requestId: last.request_id, backupRef: last.backup_ref } : null,
      backups,
    };
  }

  private event(type: string, adminId: string, at: string, fields: { playerId?: string | null; teamId?: string | null; amount?: number | null; metadata?: Record<string, unknown> } = {}) {
    return this.db
      .prepare("INSERT INTO auction_events (event_type, player_id, team_id, amount, admin_id, timestamp, metadata) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
      .bind(type, fields.playerId ?? null, fields.teamId ?? null, fields.amount ?? null, adminId, at, fields.metadata ? JSON.stringify(fields.metadata) : null);
  }

  private bump(at: string) {
    return this.db.prepare("UPDATE auction_settings SET version = version + 1, updated_at = ?1 WHERE id = 1").bind(at);
  }

  private completionInput(snap: AuctionSnapshot): CompletionInput {
    return {
      rules: snap.rules,
      teamCount: configTeams.length,
      iconCount: snap.teams.filter((t) => t.icon).length,
      poolSize: snap.counts.pool,
      soldCount: snap.counts.sold,
      teams: snap.teams.map((t) => ({ initialBudget: t.initialBudget, spent: t.spent, purchased: t.purchased })),
    };
  }

  private static requestKey(value: unknown): string {
    const key = typeof value === "string" ? value.trim() : "";
    if (!KEY.test(key)) throw new CommandError("BAD_REQUEST", "Missing request key. Reload the page and try again.");
    return key;
  }

  private async apply(adminId: string, cmd: AuctionCommand, snap: AuctionSnapshot): Promise<{ saleId?: string; bidId?: string; duplicate?: boolean }> {
    const db = this.db;
    const at = now();
    const leading = snap.bidding.highest ? { teamId: snap.bidding.highest.teamId, amount: snap.bidding.highest.amount } : null;
    const ledgerOf = (teamId: string) => {
      const t = snap.teams.find((x) => x.id === teamId);
      return t ? { initialBudget: t.initialBudget, spent: t.spent, purchased: t.purchased } : null;
    };

    switch (cmd.type) {
      case "loadPool": {
        if (snap.status !== "NOT_STARTED") throw new CommandError("POOL_LOCKED", "The pool is locked once the auction has started.");
        const { tournament, rules, teams, icons, players } = cmd.pool;
        if (!validRules(rules)) throw new CommandError("RULES_INVALID", "The auction rules in the tournament configuration are not valid.");
        const needed = teams.length * rules.playersPerTeam;
        if (teams.length !== configTeams.length) throw new CommandError("TEAMS_INVALID", `The tournament needs exactly ${configTeams.length} teams.`);
        if (players.length !== needed) {
          throw new CommandError("POOL_SIZE_MISMATCH", `The player sheet has ${players.length} players; the auction needs exactly ${needed} (${teams.length} teams × ${rules.playersPerTeam}).`);
        }
        if (new Set(players.map((p) => p.id)).size !== players.length) throw new CommandError("DUPLICATE_PLAYER", "The pool contains a duplicate player.");
        if (
          icons.length !== teams.length ||
          new Set(icons.map((i) => i.teamId)).size !== icons.length ||
          new Set(icons.map((i) => i.name.trim().toLowerCase())).size !== icons.length ||
          icons.some((i) => !teams.some((t) => t.id === i.teamId) || !i.name.trim())
        ) {
          throw new CommandError("ICONS_INVALID", "Every team needs exactly one icon player, and each icon belongs to one team only.");
        }
        // Multi-row inserts stay under D1's 100 bound parameters per statement (6 per player).
        const rows = 16;
        const playerInserts = [];
        for (let i = 0; i < players.length; i += rows) {
          const chunk = players.slice(i, i + rows);
          playerInserts.push(
            db
              .prepare(`INSERT INTO auction_players (player_id, photo_key, name, role, sheet_order, base_price) VALUES ${chunk.map(() => "(?, ?, ?, ?, ?, ?)").join(", ")}`)
              .bind(...chunk.flatMap((p) => [p.id, p.key, p.name, p.role, p.order, rules.minimumBid])),
          );
        }
        await db.batch([
          guard(db, `${S("status")} = 'NOT_STARTED' AND NOT EXISTS (SELECT 1 FROM auction_sales) AND NOT EXISTS (SELECT 1 FROM auction_bids)`),
          db.prepare("DELETE FROM auction_icons"),
          db.prepare("DELETE FROM auction_players"),
          db.prepare("DELETE FROM auction_teams"),
          db
            .prepare(
              `UPDATE auction_settings SET tournament = ?1, team_budget = ?2, players_per_team = ?3, minimum_bid = ?4, maximum_bid = ?5,
                 bid_increment_small = ?6, bid_increment_large = ?7, bid_increment_threshold = ?8,
                 current_player_id = NULL, current_lot_id = NULL, lot_open = 0, lot_number = 0, version = version + 1, updated_at = ?9
               WHERE id = 1`,
            )
            .bind(tournament, rules.teamBudget, rules.playersPerTeam, rules.minimumBid, rules.maximumBid, rules.bidIncrementSmall, rules.bidIncrementLarge, rules.bidIncrementThreshold, at),
          ...teams.map((t) =>
            db.prepare("INSERT INTO auction_teams (id, team_name, initial_budget, sort_order, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(t.id, t.name, rules.teamBudget, t.order, at),
          ),
          ...icons.map((i) => db.prepare("INSERT INTO auction_icons (team_id, icon_name, created_at) VALUES (?1, ?2, ?3)").bind(i.teamId, i.name, at)),
          ...playerInserts,
          this.event("POOL_LOADED", adminId, at, { metadata: { tournament, players: players.length, teams: teams.length, icons: icons.length } }),
        ]);
        return {};
      }

      case "start":
      case "pause":
      case "resume": {
        const target = transitionTarget(cmd.type, snap.status);
        const input = this.completionInput(snap);
        if (!target) throw new CommandError("INVALID_TRANSITION", describeTransition("INVALID_TRANSITION", input));
        // Only a loaded Victory Cup pool can start: after a hard reset the previous tournament's teams and players are still in place.
        const blocked = cmd.type === "start" ? (snap.tournament !== TOURNAMENT_ID ? "POOL_NOT_LOADED" : checkStart(input)) : null;
        if (blocked) throw new CommandError(blocked, describeTransition(blocked, input));

        const teamCount = `(SELECT COUNT(*) FROM auction_teams)`;
        const conditions: Record<typeof cmd.type, string> = {
          start: `${S("status")} = 'NOT_STARTED' AND ${S("tournament")} = '${TOURNAMENT_ID}' AND (SELECT COUNT(*) FROM auction_players) = ${teamCount} * ${S("players_per_team")} AND (SELECT COUNT(*) FROM auction_icons) = ${teamCount} AND ${teamCount} = ${configTeams.length}`,
          pause: `${S("status")} = 'ACTIVE'`,
          resume: `${S("status")} = 'PAUSED'`,
        };
        const eventType = { start: "AUCTION_STARTED", pause: "AUCTION_PAUSED", resume: "AUCTION_RESUMED" }[cmd.type];
        await db.batch([
          guard(db, conditions[cmd.type]),
          db.prepare("UPDATE auction_settings SET status = ?1 WHERE id = 1").bind(target),
          this.event(eventType, adminId, at),
          this.bump(at),
        ]);
        return {};
      }

      case "complete": {
        const input = this.completionInput(snap);
        if (!transitionTarget("complete", snap.status)) throw new CommandError("INVALID_TRANSITION", describeTransition("INVALID_TRANSITION", input));
        const close = db.prepare("UPDATE auction_settings SET status = 'COMPLETED', current_player_id = NULL, lot_open = 0, version = version + 1, updated_at = ?1 WHERE id = 1").bind(at);

        if (cmd.force) {
          // Super-admin closes the auction before every quota is filled: a reason is required and recorded.
          if (!validReason(cmd.reason)) throw new CommandError("REASON_REQUIRED", "Give a reason for closing the auction early (5–300 characters).");
          if (snap.bidding.open && snap.bidding.bids.length) throw new CommandError("BIDS_OPEN", describeRejection("BIDS_OPEN", snap.rules));
          const incomplete = snap.teams.filter((t) => t.purchased !== snap.rules.playersPerTeam).map((t) => ({ teamId: t.id, purchased: t.purchased }));
          await db.batch([
            guard(db, `${S("status")} IN ('ACTIVE','PAUSED') AND NOT (${S("lot_open")} = 1 AND ${LIVE_BIDS} > 0)`),
            this.event("AUCTION_COMPLETED", adminId, at, {
              metadata: { forced: true, reason: cmd.reason.trim(), sold: snap.counts.sold, unsold: snap.counts.unsold, available: snap.counts.available, incomplete },
            }),
            close,
          ]);
          return {};
        }

        const blocked = checkCompletion(input);
        if (blocked) throw new CommandError(blocked, describeTransition(blocked, input));
        const ppt = S("players_per_team");
        await db.batch([
          guard(
            db,
            `${S("status")} IN ('ACTIVE','PAUSED')
             AND NOT EXISTS (SELECT 1 FROM auction_players WHERE status <> 'SOLD')
             AND NOT EXISTS (SELECT 1 FROM auction_teams t WHERE ${LIVE_COUNT("t.id")} <> ${ppt} OR ${LIVE_SPENT("t.id")} > t.initial_budget)
             AND (SELECT COUNT(*) FROM auction_icons) = (SELECT COUNT(*) FROM auction_teams)`,
          ),
          this.event("AUCTION_COMPLETED", adminId, at),
          close,
        ]);
        return {};
      }

      case "select": {
        const player = snap.players.find((p) => p.id === cmd.playerId) ?? null;
        const rejection = checkSelect({ status: snap.status, player, openBids: snap.bidding.open && snap.bidding.bids.length > 0 });
        if (rejection) throw new CommandError(rejection, describeRejection(rejection, snap.rules));
        const lotId = crypto.randomUUID();
        await db.batch([
          guard(
            db,
            `${S("status")} = 'ACTIVE'
             AND EXISTS (SELECT 1 FROM auction_players WHERE player_id = ?1 AND status IN ('AVAILABLE','UNSOLD'))
             AND NOT (${S("lot_open")} = 1 AND ${LIVE_BIDS} > 0)`,
            cmd.playerId,
          ),
          this.event("PLAYER_SELECTED", adminId, at, { playerId: cmd.playerId, metadata: { lot: snap.bidding.lotNumber + 1 } }),
          db
            .prepare(
              `UPDATE auction_settings SET current_player_id = ?1, current_lot_id = ?2, lot_open = 1, lot_number = lot_number + 1,
                 version = version + 1, updated_at = ?3 WHERE id = 1`,
            )
            .bind(cmd.playerId, lotId, at),
        ]);
        return {};
      }

      case "bid":
      case "manualBid": {
        // A manual bid is a bid at a typed amount: same rules, records and undo, except that it may skip ladder steps.
        const expected = cmd.type === "manualBid" ? cmd.expectedHighest : undefined;
        const requestKey = AuctionRoom.requestKey(cmd.idempotencyKey);
        if (expected === undefined && requestKey.startsWith(MANUAL_KEY)) throw new CommandError("BAD_REQUEST", "Invalid request key. Reload the page and try again.");
        const key = expected === undefined ? requestKey : MANUAL_KEY + requestKey;
        // Same request again (double-click, network retry): report the original outcome.
        const prior = await db.prepare("SELECT id, player_id, team_id, amount FROM auction_bids WHERE idempotency_key = ?1").bind(key).first();
        if (prior) {
          if (prior.player_id !== cmd.playerId || prior.team_id !== cmd.teamId || num(prior.amount) !== cmd.amount) {
            throw new CommandError("IDEMPOTENCY_CONFLICT", "This bid confirmation was already used for a different bid.");
          }
          return { bidId: String(prior.id), duplicate: true };
        }
        const player = snap.players.find((p) => p.id === cmd.playerId) ?? null;
        const ledger = ledgerOf(cmd.teamId);
        const input = {
          rules: snap.rules,
          status: snap.status,
          currentPlayerId: snap.currentPlayerId,
          lotOpen: snap.bidding.open,
          player: player ? { id: player.id, status: player.status, basePrice: player.basePrice } : null,
          highest: leading,
          teamId: cmd.teamId,
          team: ledger,
          amount: cmd.amount,
        };
        const rejection = expected === undefined ? checkBid(input) : checkManualBid({ ...input, expectedHighest: expected });
        if (rejection) throw new CommandError(rejection, describeRejection(rejection, snap.rules, ledger ? teamPosition(snap.rules, ledger) : undefined));

        // The amount: exactly the next step (ladder bid), or any ladder step from the next one upwards against the
        // highest bid the auctioneer saw (manual bid). Budget, reserve and quota are re-checked here in both cases.
        const amountRule = expected === undefined ? `?3 = ${NEXT_BID("?1")}` : `COALESCE(${TOP_AMOUNT}, 0) = ?5 AND ?3 >= ${NEXT_BID("?1")} AND ${ON_LADDER("?3")}`;
        const bidId = crypto.randomUUID();
        await db.batch([
          guard(
            db,
            `${S("status")} = 'ACTIVE'
             AND ${S("lot_open")} = 1
             AND ${S("current_player_id")} = ?1
             AND ${LOT} = ?4
             AND EXISTS (SELECT 1 FROM auction_players WHERE player_id = ?1 AND status IN ('AVAILABLE','UNSOLD'))
             AND EXISTS (SELECT 1 FROM auction_teams WHERE id = ?2)
             AND COALESCE(${TOP_TEAM}, '') <> ?2
             AND ?3 = CAST(?3 AS INTEGER)
             AND ${amountRule}
             AND ?3 <= ${S("maximum_bid")}
             AND ${AFFORDABLE("?2", "?3")}`,
            cmd.playerId,
            cmd.teamId,
            cmd.amount,
            snap.bidding.lotId,
            ...(expected === undefined ? [] : [expected ?? 0]),
          ),
          db
            .prepare("INSERT INTO auction_bids (id, lot_id, player_id, team_id, amount, admin_id, created_at, idempotency_key) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)")
            .bind(bidId, snap.bidding.lotId, cmd.playerId, cmd.teamId, cmd.amount, adminId, at, key),
          this.bump(at),
        ]);
        if (expected !== undefined) {
          console.log(`[auction] MANUAL BID player=${cmd.playerId} team=${cmd.teamId} amount=${cmd.amount} admin=${adminId} bid=${bidId} version=${snap.version + 1}`);
        }
        return { bidId };
      }

      case "undoBid": {
        const bid = await db.prepare("SELECT id, retracted_at FROM auction_bids WHERE id = ?1").bind(cmd.bidId).first();
        if (!bid) throw new CommandError("BID_NOT_FOUND", "That bid does not exist.");
        if (bid.retracted_at) return { bidId: cmd.bidId, duplicate: true };
        if (snap.status !== "ACTIVE" && snap.status !== "PAUSED") throw new CommandError("AUCTION_NOT_ACTIVE", describeRejection("AUCTION_NOT_ACTIVE", snap.rules));
        if (!snap.bidding.open || snap.bidding.highest?.bidId !== cmd.bidId) {
          throw new CommandError("BID_NOT_LATEST", "Only the latest bid on the player on screen can be undone.");
        }
        await db.batch([
          guard(db, `${S("status")} IN ('ACTIVE','PAUSED') AND ${S("lot_open")} = 1 AND ${TOP_BID} = ?1`, cmd.bidId),
          db.prepare("UPDATE auction_bids SET retracted_at = ?2, retracted_by = ?3 WHERE id = ?1 AND retracted_at IS NULL").bind(cmd.bidId, at, adminId),
          this.bump(at),
        ]);
        return { bidId: cmd.bidId };
      }

      case "sell": {
        const key = AuctionRoom.requestKey(cmd.idempotencyKey);
        // Same request again (double-click, network retry): report the original outcome.
        const prior = await db.prepare("SELECT id, player_id, team_id, sold_price FROM auction_sales WHERE idempotency_key = ?1").bind(key).first();
        if (prior) {
          if (prior.player_id !== cmd.playerId || prior.team_id !== cmd.teamId || num(prior.sold_price) !== cmd.price) {
            throw new CommandError("IDEMPOTENCY_CONFLICT", "This confirmation was already used for a different sale.");
          }
          return { saleId: String(prior.id), duplicate: true };
        }

        const player = snap.players.find((p) => p.id === cmd.playerId) ?? null;
        const ledger = ledgerOf(cmd.teamId);
        const rejection = checkSale({
          rules: snap.rules,
          status: snap.status,
          currentPlayerId: snap.currentPlayerId,
          lotOpen: snap.bidding.open,
          player: player ? { id: player.id, status: player.status } : null,
          highest: leading,
          teamId: cmd.teamId,
          team: ledger,
          price: cmd.price,
        });
        if (rejection) throw new CommandError(rejection, describeRejection(rejection, snap.rules, ledger ? teamPosition(snap.rules, ledger) : undefined));

        const saleId = crypto.randomUUID();
        await db.batch([
          guard(
            db,
            `${S("status")} = 'ACTIVE'
             AND ${S("lot_open")} = 1
             AND ${S("current_player_id")} = ?1
             AND EXISTS (SELECT 1 FROM auction_players WHERE player_id = ?1 AND status IN ('AVAILABLE','UNSOLD'))
             AND EXISTS (SELECT 1 FROM auction_teams WHERE id = ?2)
             AND ${TOP_TEAM} = ?2
             AND ${TOP_AMOUNT} = ?3
             AND ?3 = CAST(?3 AS INTEGER)
             AND ?3 <= ${S("maximum_bid")}
             AND ${ON_LADDER("?3")}
             AND ${AFFORDABLE("?2", "?3")}`,
            cmd.playerId,
            cmd.teamId,
            cmd.price,
          ),
          db
            .prepare(
              `INSERT INTO auction_sales (id, player_id, team_id, sold_price, confirmed_at, admin_id, idempotency_key, lot_id, lot_number)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ${LOT}, ${S("lot_number")})`,
            )
            .bind(saleId, cmd.playerId, cmd.teamId, cmd.price, at, adminId, key),
          db
            .prepare("UPDATE auction_players SET status = 'SOLD', winning_team_id = ?2, sold_price = ?3, sold_at = ?4 WHERE player_id = ?1")
            .bind(cmd.playerId, cmd.teamId, cmd.price, at),
          this.event("PLAYER_SOLD", adminId, at, { playerId: cmd.playerId, teamId: cmd.teamId, amount: cmd.price, metadata: { saleId, lot: snap.bidding.lotNumber, bids: snap.bidding.bids.length } }),
          db.prepare("UPDATE auction_settings SET lot_open = 0, version = version + 1, updated_at = ?1 WHERE id = 1").bind(at),
        ]);
        return { saleId };
      }

      case "unsold": {
        const player = snap.players.find((p) => p.id === cmd.playerId) ?? null;
        const rejection = checkUnsold({ status: snap.status, currentPlayerId: snap.currentPlayerId, lotOpen: snap.bidding.open, player, hasBids: snap.bidding.bids.length > 0 });
        if (rejection) throw new CommandError(rejection, describeRejection(rejection, snap.rules));
        await db.batch([
          guard(
            db,
            `${S("status")} = 'ACTIVE' AND ${S("lot_open")} = 1 AND ${S("current_player_id")} = ?1 AND ${LIVE_BIDS} = 0
             AND EXISTS (SELECT 1 FROM auction_players WHERE player_id = ?1 AND status IN ('AVAILABLE','UNSOLD'))`,
            cmd.playerId,
          ),
          db.prepare("UPDATE auction_players SET status = 'UNSOLD', unsold_count = unsold_count + 1 WHERE player_id = ?1").bind(cmd.playerId),
          this.event("PLAYER_UNSOLD", adminId, at, { playerId: cmd.playerId, metadata: { round: (player?.unsoldCount ?? 0) + 1, lot: snap.bidding.lotNumber } }),
          db.prepare("UPDATE auction_settings SET lot_open = 0, version = version + 1, updated_at = ?1 WHERE id = 1").bind(at),
        ]);
        return {};
      }

      case "correct": {
        const key = AuctionRoom.requestKey(cmd.idempotencyKey);
        const prior = await this.priorCorrection(key, { action: ["CHANGE_PRICE", "CHANGE_TEAM", "CHANGE_PRICE_TEAM"], saleId: cmd.saleId, teamId: cmd.teamId, price: cmd.price });
        if (prior) return prior;
        if (!validReason(cmd.reason)) throw new CommandError("REASON_REQUIRED", "Give a reason for the correction (5–300 characters).");
        const reason = cmd.reason.trim();

        const sale = await db.prepare("SELECT id, player_id, team_id, sold_price, reversed_at FROM auction_sales WHERE id = ?1").bind(cmd.saleId).first();
        if (!sale) throw new CommandError("SALE_NOT_FOUND", "That sale does not exist.");
        const from = { teamId: String(sale.team_id), price: num(sale.sold_price) };
        const target = snap.teams.find((t) => t.id === cmd.teamId) ?? null;
        const input = {
          rules: snap.rules,
          status: snap.status,
          sale: { ...from, active: !sale.reversed_at },
          target: target ? { id: target.id, initialBudget: target.initialBudget, spent: target.spent, purchased: target.purchased } : null,
          price: cmd.price,
        };
        const rejection = checkCorrection(input);
        if (rejection) {
          const ledger = correctionLedger(input);
          throw new CommandError(rejection, describeRejection(rejection, snap.rules, ledger ? teamPosition(snap.rules, ledger) : undefined));
        }
        const action = correctionAction(from, { teamId: cmd.teamId, price: cmd.price });
        if (!action) throw new CommandError("NO_CHANGE", "Change the team, the price or both.");

        const playerId = String(sale.player_id);
        const newSaleId = crypto.randomUUID();
        // Target team's live sales, not counting the sale being replaced.
        const others = (col: string) => `(SELECT ${col} FROM auction_sales WHERE team_id = ?3 AND reversed_at IS NULL AND id <> ?1)`;
        await db.batch([
          guard(
            db,
            `${S("status")} IN ('ACTIVE','PAUSED')
             AND EXISTS (SELECT 1 FROM auction_sales s JOIN auction_players p ON p.player_id = s.player_id
                         WHERE s.id = ?1 AND s.player_id = ?2 AND s.reversed_at IS NULL AND s.team_id = ?5 AND s.sold_price = ?6
                           AND p.status = 'SOLD' AND p.winning_team_id = s.team_id)
             AND EXISTS (SELECT 1 FROM auction_teams WHERE id = ?3)
             AND ?4 = CAST(?4 AS INTEGER)
             AND ?4 >= ${S("minimum_bid")} AND ?4 <= ${S("maximum_bid")}
             AND ${ON_LADDER("?4")}
             AND ${others("COUNT(*)")} < ${S("players_per_team")}
             AND ?4 <= (SELECT initial_budget FROM auction_teams WHERE id = ?3) - ${others("COALESCE(SUM(sold_price), 0)")}
                       - (${S("players_per_team")} - 1 - ${others("COUNT(*)")}) * ${S("minimum_bid")}`,
            cmd.saleId,
            playerId,
            cmd.teamId,
            cmd.price,
            from.teamId,
            from.price,
          ),
          db.prepare("UPDATE auction_sales SET reversed_at = ?2, reversed_by = ?3, reversal_reason = ?4 WHERE id = ?1").bind(cmd.saleId, at, adminId, `Corrected: ${reason}`),
          // The replacement keeps the original sale's lot and auction sequence.
          db
            .prepare(
              `INSERT INTO auction_sales (id, player_id, team_id, sold_price, confirmed_at, admin_id, idempotency_key, lot_id, lot_number)
               SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, lot_id, lot_number FROM auction_sales WHERE id = ?8`,
            )
            .bind(newSaleId, playerId, cmd.teamId, cmd.price, at, adminId, `correction-${key}`, cmd.saleId),
          db.prepare("UPDATE auction_players SET status = 'SOLD', winning_team_id = ?2, sold_price = ?3, sold_at = ?4 WHERE player_id = ?1").bind(playerId, cmd.teamId, cmd.price, at),
          this.correctionRow({ action, playerId, originalSaleId: cmd.saleId, replacementSaleId: newSaleId, fromTeamId: from.teamId, toTeamId: cmd.teamId, fromPrice: from.price, toPrice: cmd.price, reason, adminId, at, key }),
          this.event("SALE_CORRECTED", adminId, at, {
            playerId,
            teamId: cmd.teamId,
            amount: cmd.price,
            metadata: { action, originalSaleId: cmd.saleId, newSaleId, fromTeamId: from.teamId, fromPrice: from.price, reason },
          }),
          this.bump(at),
        ]);
        return { saleId: newSaleId };
      }

      case "undo": {
        const key = AuctionRoom.requestKey(cmd.idempotencyKey);
        const prior = await this.priorCorrection(key, { action: ["UNDO_SALE"], saleId: cmd.saleId });
        if (prior) return prior;
        if (!validReason(cmd.reason)) throw new CommandError("REASON_REQUIRED", "Give a reason for undoing the sale (5–300 characters).");
        const reason = cmd.reason.trim();
        if (snap.status !== "ACTIVE" && snap.status !== "PAUSED") throw new CommandError("AUCTION_CLOSED", describeRejection("AUCTION_CLOSED", snap.rules));
        const sale = await db.prepare("SELECT id, player_id, team_id, sold_price, reversed_at FROM auction_sales WHERE id = ?1").bind(cmd.saleId).first();
        if (!sale) throw new CommandError("SALE_NOT_FOUND", "That sale does not exist.");
        if (sale.reversed_at) throw new CommandError("SALE_NOT_ACTIVE", describeRejection("SALE_NOT_ACTIVE", snap.rules));
        const playerId = String(sale.player_id);
        await db.batch([
          guard(
            db,
            `${S("status")} IN ('ACTIVE','PAUSED')
             AND EXISTS (SELECT 1 FROM auction_sales s JOIN auction_players p ON p.player_id = s.player_id
                         WHERE s.id = ?1 AND s.reversed_at IS NULL AND p.status = 'SOLD' AND p.winning_team_id = s.team_id)`,
            cmd.saleId,
          ),
          db.prepare("UPDATE auction_sales SET reversed_at = ?2, reversed_by = ?3, reversal_reason = ?4 WHERE id = ?1").bind(cmd.saleId, at, adminId, `Undone: ${reason}`),
          db.prepare("UPDATE auction_players SET status = 'UNSOLD', winning_team_id = NULL, sold_price = NULL, sold_at = NULL WHERE player_id = ?1").bind(playerId),
          this.correctionRow({ action: "UNDO_SALE", playerId, originalSaleId: cmd.saleId, fromTeamId: String(sale.team_id), fromPrice: num(sale.sold_price), reason, adminId, at, key }),
          this.event("SALE_REVERSED", adminId, at, { playerId, teamId: String(sale.team_id), amount: num(sale.sold_price), metadata: { action: "UNDO_SALE", saleId: cmd.saleId, reason } }),
          this.bump(at),
        ]);
        return { saleId: cmd.saleId };
      }

      case "reopen": {
        const key = AuctionRoom.requestKey(cmd.idempotencyKey);
        const prior = await this.priorCorrection(key, { action: ["REOPEN_PLAYER"], playerId: cmd.playerId });
        if (prior) return prior;
        if (!validReason(cmd.reason)) throw new CommandError("REASON_REQUIRED", "Give a reason for reopening the player (5–300 characters).");
        const reason = cmd.reason.trim();
        if (snap.status !== "ACTIVE" && snap.status !== "PAUSED") throw new CommandError("AUCTION_CLOSED", describeRejection("AUCTION_CLOSED", snap.rules));
        const player = snap.players.find((p) => p.id === cmd.playerId);
        if (!player) throw new CommandError("PLAYER_NOT_FOUND", describeRejection("PLAYER_NOT_FOUND", snap.rules));
        if (player.status !== "UNSOLD") throw new CommandError("PLAYER_NOT_UNSOLD", "Only an UNSOLD player can be returned to AVAILABLE.");
        await db.batch([
          guard(db, `${S("status")} IN ('ACTIVE','PAUSED') AND EXISTS (SELECT 1 FROM auction_players WHERE player_id = ?1 AND status = 'UNSOLD')`, cmd.playerId),
          db.prepare("UPDATE auction_players SET status = 'AVAILABLE' WHERE player_id = ?1").bind(cmd.playerId),
          this.correctionRow({ action: "REOPEN_PLAYER", playerId: cmd.playerId, reason, adminId, at, key }),
          this.event("PLAYER_REOPENED", adminId, at, { playerId: cmd.playerId, metadata: { reason, unsoldRounds: player.unsoldCount } }),
          this.bump(at),
        ]);
        return {};
      }
    }
  }
}
