"use client";

import { AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Gavel,
  LogOut,
  Pause,
  Pencil,
  Play,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Trophy,
  Undo2,
  UserX,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CORRECTION_LABEL, SALE_STATE_LABEL, saleHistory, type SaleState } from "@/auction/history";
import { checkBid, checkManualBid, describeRejection, ladderFloor, nextBid, teamPosition, validReason, type SaleRejection } from "@/auction/rules";
import { holdsOtherTournament } from "@/auction/tournament";
import type { AuctionAdminDetail, AuctionPlayerView, AuctionSnapshot, AuctionTeamView, CommandResult } from "@/auction/types";
import { teams as configTeams } from "@/config/tournament";
import { TOURNAMENT_ID, victoryCup } from "@/config/victory-cup";
import { PlayerPhoto } from "@/components/players/PlayerPhoto";
import { VictoryCrest } from "@/components/victory-cup/VictoryCrest";
import { cn, normalizeForSearch } from "@/lib/utils";
import { ConnectionPill, StatusPill, TeamLogo, inr, roleText } from "./bits";
import type { ResetInfo } from "@/auction/reset";
import { CorrectionDialog, type CorrectableSale } from "./CorrectionDialog";
import { DangerZone } from "./DangerZone";
import { Modal } from "./Modal";
import { TeamBudgetCard } from "./TeamBudgetCard";
import { useAuctionLive } from "./useAuctionLive";

type Notice = { kind: "ok" | "error"; text: string } | null;
type Dialog =
  | { kind: "sell"; player: AuctionPlayerView; team: AuctionTeamView; price: number; key: string }
  | { kind: "unsold"; player: AuctionPlayerView }
  | { kind: "correct"; sale: CorrectableSale }
  | { kind: "reopen"; player: AuctionPlayerView; key: string }
  | { kind: "status"; action: "start" | "pause" | "resume" | "complete" | "loadPool" }
  | null;
type StatusAction = Extract<NonNullable<Dialog>, { kind: "status" }>["action"];

const STATUS_FILTERS = ["ALL", "AVAILABLE", "UNSOLD", "SOLD"] as const;

export function ControlRoom({ initial, adminId, superAdmin, csrf, danger }: { initial: AuctionSnapshot; adminId: string; superAdmin: boolean; csrf: string; danger: ResetInfo | null }) {
  const { snapshot, connection, apply } = useAuctionLive(initial);
  const s = snapshot ?? initial;
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [detail, setDetail] = useState<AuctionAdminDetail | null>(null);
  const [sessionLost, setSessionLost] = useState(false);

  const players = useMemo(() => new Map(s.players.map((p) => [p.id, p])), [s.players]);
  const teams = useMemo(() => new Map(s.teams.map((t) => [t.id, t])), [s.teams]);
  const current = s.currentPlayerId ? players.get(s.currentPlayerId) ?? null : null;

  const send = useCallback(
    async (body: Record<string, unknown>, success?: string): Promise<CommandResult | null> => {
      setBusy(true);
      try {
        const res = await fetch("/api/auction/admin/command", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify(body),
        });
        if (res.status === 401) {
          setSessionLost(true);
          return null;
        }
        const data = (await res.json()) as CommandResult;
        if (data.snapshot) apply(data.snapshot);
        setNotice(data.ok ? (success ? { kind: "ok", text: data.duplicate ? `${success} (already recorded)` : success } : null) : { kind: "error", text: data.message });
        return data;
      } catch {
        setNotice({ kind: "error", text: "Network error — the action may not have reached the server. Check the live status before retrying." });
        return null;
      } finally {
        setBusy(false);
      }
    },
    [apply, csrf],
  );

  // Admin-only audit detail, refreshed whenever the auction changes.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/auction/admin/detail", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<AuctionAdminDetail>) : null))
      .then((d) => {
        if (!cancelled && d) setDetail(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [s.version]);

  async function logout() {
    await fetch("/api/auction/admin/logout", { method: "POST" }).catch(() => {});
    window.location.reload();
  }

  const active = s.status === "ACTIVE";
  const running = s.status === "ACTIVE" || s.status === "PAUSED";
  const bidsOpen = s.bidding.open && s.bidding.bids.length > 0;
  const legacy = holdsOtherTournament(s);

  const select = (player: AuctionPlayerView) => void send({ type: "select", playerId: player.id }, `${player.name} is on screen. Bidding is open.`);
  const bid = async (team: AuctionTeamView, amount: number) => {
    const result = await send({ type: "bid", playerId: s.currentPlayerId, teamId: team.id, amount, idempotencyKey: crypto.randomUUID() }, `${team.name} bids ${inr(amount)}.`);
    return !!result?.ok;
  };
  const manualBid = (team: AuctionTeamView, amount: number, expectedHighest: number | null, idempotencyKey: string) =>
    send({ type: "manualBid", playerId: s.currentPlayerId, teamId: team.id, amount, expectedHighest, idempotencyKey }, `${team.name} bids ${inr(amount)} (manual bid).`);
  const undoBid = (bidId: string) => void send({ type: "undoBid", bidId }, "Last bid undone.");

  return (
    <div data-standalone className="min-h-dvh bg-[#060a14] text-white">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#060a14]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1800px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 lg:px-6">
          <div className="flex items-center gap-3">
            <VictoryCrest className="h-10 w-9" />
            <div className="leading-tight">
              <p className="text-[11px] font-extrabold tracking-[0.18em] text-white/70">
                {victoryCup.name} · {victoryCup.season}
              </p>
              <h1 className="text-base font-black tracking-[0.16em] text-gold-light">AUCTION CONTROL ROOM</h1>
            </div>
          </div>
          <StatusPill status={s.status} />
          <ConnectionPill connection={connection} />
          <span className={cn("rounded-full px-2.5 py-0.5 text-[10px] font-black tracking-[0.18em]", superAdmin ? "bg-gold/20 text-gold-light" : "bg-white/10 text-white/70")}>
            {superAdmin ? "SUPER ADMIN" : "AUCTIONEER"}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <StatusControls
              status={s.status}
              busy={busy}
              superAdmin={superAdmin}
              poolReady={s.tournament === TOURNAMENT_ID && s.counts.pool === s.teams.length * s.rules.playersPerTeam}
              onAction={(action) => setDialog({ kind: "status", action })}
            />
            <a href="/auction/player-presentation" target="_blank" rel="noopener" className="btn-ghost" title="Public screens: 1 Players · 2 Squads · 3 Summary">
              <ExternalLink className="size-4" aria-hidden="true" /> Presenter
            </a>
            <a href="/auction/team-squads" target="_blank" rel="noopener" className="btn-ghost hidden md:inline-flex">
              <Users className="size-4" aria-hidden="true" /> Squads
            </a>
            <span className="hidden text-xs text-white/50 md:inline">
              Signed in as <b className="text-white/80">{adminId}</b>
            </span>
            <button type="button" onClick={logout} className="btn-ghost" aria-label="Log out">
              <LogOut className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
        <SectionNav />
      </header>

      <div className="mx-auto max-w-[1800px] space-y-5 px-4 py-5 lg:px-6">
        {sessionLost && (
          <p role="alert" className="rounded-xl border border-red-400/40 bg-red-500/15 px-4 py-3 text-sm text-red-100">
            Your session has ended. <button className="font-bold underline" onClick={() => window.location.reload()}>Sign in again</button> — nothing after this point was saved.
          </p>
        )}
        <div aria-live="polite" className="min-h-0">
          {notice && (
            <p className={cn("flex items-start justify-between gap-4 rounded-xl px-4 py-3 text-sm font-semibold", notice.kind === "ok" ? "border border-emerald-400/30 bg-emerald-500/10 text-emerald-100" : "border border-red-400/40 bg-red-500/15 text-red-100")}>
              {notice.text}
              <button type="button" className="text-xs opacity-70 hover:opacity-100" onClick={() => setNotice(null)}>
                Dismiss
              </button>
            </p>
          )}
        </div>

        {legacy && (
          <p role="alert" className="flex items-start gap-3 rounded-xl border border-amber-400/50 bg-amber-400/10 px-4 py-3 text-sm text-amber-50">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-300" aria-hidden="true" />
            {s.status !== "NOT_STARTED" || s.counts.sold > 0 ? (
              <span>
                <b>The database still holds the previous tournament&rsquo;s auction</b> ({s.counts.pool} players, {s.counts.sold} sold). Public screens show the pre-auction
                view until a super admin runs <b>HARD RESET</b> (Danger Zone, verified backup first) and then <b>loads the Victory Cup pool</b>.
              </span>
            ) : (
              <span>
                <b>The previous tournament&rsquo;s auction has been cleared</b>; its {s.counts.pool} players are still in the pool. Public screens show the pre-auction view until
                a super admin <b>loads the Victory Cup pool</b> (Set up, below).
              </span>
            )}
          </p>
        )}

        <Stats s={s} />

        {s.status === "NOT_STARTED" && <SetupPanel s={s} busy={busy} superAdmin={superAdmin} onLoad={() => setDialog({ kind: "status", action: "loadPool" })} />}
        {s.status === "PAUSED" && <p className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm font-semibold text-amber-100">Auction paused — bids, sales and player changes are blocked until you resume.</p>}
        {s.status === "COMPLETED" && <p className="rounded-xl border border-gold/50 bg-gold/10 px-4 py-3 text-sm font-semibold text-gold-light">Auction completed. Download the final report below.</p>}

        <div className="grid gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
          <div id="select-player" className="min-w-0 scroll-mt-14">
            <PlayerSelector
              s={s}
              teams={teams}
              disabled={!active || busy || bidsOpen}
              locked={bidsOpen}
              onSelect={(id) => {
                const p = players.get(id);
                if (p) select(p);
              }}
            />
          </div>
          <div id="auction" className="min-w-0 scroll-mt-14">
            <BiddingPanel
              s={s}
              current={current}
              teams={teams}
              busy={busy}
              onSelect={select}
              onBid={bid}
              onManualBid={manualBid}
              onUndoBid={undoBid}
              onSell={() => {
                const top = s.bidding.highest;
                const leader = top ? teams.get(top.teamId) : undefined;
                if (current && leader && top) setDialog({ kind: "sell", player: current, team: leader, price: top.amount, key: crypto.randomUUID() });
              }}
              onUnsold={() => current && setDialog({ kind: "unsold", player: current })}
            />
          </div>
        </div>

        <RecentSales s={s} players={players} teams={teams} canCorrect={superAdmin && running && !busy} onCorrect={(sale) => setDialog({ kind: "correct", sale })} />

        <section id="team-budgets" aria-labelledby="teams-heading" className="scroll-mt-14">
          <h2 id="teams-heading" className="section-title">TEAM BUDGETS</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {s.teams.map((t) => (
              <TeamBudgetCard key={t.id} team={t} playersPerTeam={s.rules.playersPerTeam} leading={s.bidding.open && s.bidding.highest?.teamId === t.id} />
            ))}
          </div>
        </section>

        <CorrectionsPanel
          s={s}
          detail={detail}
          players={players}
          teams={teams}
          superAdmin={superAdmin}
          canCorrect={superAdmin && running && !busy}
          onCorrect={(sale) => setDialog({ kind: "correct", sale })}
          onReopen={(player) => setDialog({ kind: "reopen", player, key: crypto.randomUUID() })}
        />
        <ActivityLog detail={detail} players={players} teams={teams} />

        <section id="reports" aria-labelledby="reports-heading" className="scroll-mt-14 rounded-2xl border border-white/10 bg-[#0b1222]/80 p-4">
          <h2 id="reports-heading" className="section-title">REPORTS {s.status !== "COMPLETED" && <span className="text-white/40">· PROVISIONAL UNTIL COMPLETED</span>}</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href="/api/auction/admin/report" className="btn-ghost">
              <Download className="size-4" aria-hidden="true" /> Download CSV
            </a>
            <a href="/auction/admin/report" target="_blank" rel="noopener" className="btn-ghost">
              <Printer className="size-4" aria-hidden="true" /> Printable team report
            </a>
            <a href="/auction/team-squads" target="_blank" rel="noopener" className="btn-ghost">
              <Users className="size-4" aria-hidden="true" /> Team Squads Live
            </a>
            <a href="/auction/auction-summary" target="_blank" rel="noopener" className="btn-ghost">
              <Trophy className="size-4" aria-hidden="true" /> Auction summary
            </a>
          </div>
        </section>

        {/* Super-admins only, deliberately last and apart from every auction control. */}
        {danger && <DangerZone info={danger} s={s} csrf={csrf} onApply={apply} />}
      </div>

      <AnimatePresence>
        {dialog?.kind === "correct" && (
          <CorrectionDialog
            key={dialog.sale.saleId}
            s={s}
            sale={dialog.sale}
            player={players.get(dialog.sale.playerId)}
            teams={teams}
            busy={busy}
            onSubmit={send}
            onClose={() => setDialog(null)}
          />
        )}
        {dialog && dialog.kind !== "correct" && (
          <ConfirmDialog
            key={dialog.kind}
            dialog={dialog}
            s={s}
            busy={busy}
            onClose={() => setDialog(null)}
            onConfirm={async (extra) => {
              if (!dialog) return;
              let result: CommandResult | null = null;
              if (dialog.kind === "sell") {
                result = await send(
                  { type: "sell", playerId: dialog.player.id, teamId: dialog.team.id, price: dialog.price, idempotencyKey: dialog.key },
                  `SOLD: ${dialog.player.name} to ${dialog.team.name} for ${inr(dialog.price)}.`,
                );
              } else if (dialog.kind === "unsold") {
                result = await send({ type: "unsold", playerId: dialog.player.id }, `${dialog.player.name} marked UNSOLD. They stay eligible for a later round.`);
              } else if (dialog.kind === "reopen") {
                result = await send(
                  { type: "reopen", playerId: dialog.player.id, reason: extra ?? "", idempotencyKey: dialog.key },
                  `${dialog.player.name} is AVAILABLE again and can be auctioned.`,
                );
              } else if (dialog.action === "complete" && extra !== undefined) {
                result = await send({ type: "complete", force: true, reason: extra }, "Auction closed early. The reason is in the audit log.");
              } else {
                const labels: Record<StatusAction, string> = {
                  start: "Auction started.",
                  pause: "Auction paused.",
                  resume: "Auction resumed.",
                  complete: "Auction completed.",
                  loadPool: "Victory Cup player pool loaded.",
                };
                result = await send({ type: dialog.action }, labels[dialog.action]);
              }
              // Dialogs that take a reason stay open after a refusal, so the text is not lost.
              const keepsReason = dialog.kind === "reopen" || (dialog.kind === "status" && dialog.action === "complete" && extra !== undefined);
              if (result?.ok || !keepsReason) setDialog(null);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

const SECTIONS = [
  ["select-player", "SELECT PLAYER"],
  ["auction", "BIDDING"],
  ["recent-sales", "RECENT SALES"],
  ["team-budgets", "TEAM BUDGETS"],
  ["history", "HISTORY & CORRECTIONS"],
  ["reports", "REPORTS"],
] as const;

/** Jump bar for the long control room; highlights the section in view. */
function SectionNav() {
  const [active, setActive] = useState<string>(SECTIONS[0][0]);
  useEffect(() => {
    const els = SECTIONS.map(([id]) => document.getElementById(id)).filter((e): e is HTMLElement => e !== null);
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setActive(hit.target.id);
      },
      { rootMargin: "-25% 0px -65% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return (
    <nav aria-label="Control room sections" className="no-scrollbar mx-auto flex max-w-[1800px] gap-1 overflow-x-auto px-4 pb-2 lg:px-6">
      {SECTIONS.map(([id, label]) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={active === id ? "location" : undefined}
          className={cn(
            "shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-extrabold tracking-[0.16em] transition-colors",
            active === id ? "bg-gold/15 text-gold-light ring-1 ring-gold/40" : "text-white/55 hover:bg-white/[0.06] hover:text-white",
          )}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}

/** Latest live sales with one-click access to Correct / Undo (opens the full correction dialog). */
function RecentSales({
  s,
  players,
  teams,
  canCorrect,
  onCorrect,
}: {
  s: AuctionSnapshot;
  players: Map<string, AuctionPlayerView>;
  teams: Map<string, AuctionTeamView>;
  canCorrect: boolean;
  onCorrect: (sale: CorrectableSale) => void;
}) {
  const rows = s.recent.slice(0, 6);
  return (
    <section id="recent-sales" aria-labelledby="recent-heading" className="scroll-mt-14 rounded-2xl border border-white/10 bg-[#0b1222]/80 p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="recent-heading" className="section-title">RECENT SALES</h2>
        <p className="text-xs text-white/45">Wrong team or price? Correct / Undo opens the correction dialog; every change stays in the history.</p>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-white/40">No sales yet.</p>
      ) : (
        <ul className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 2xl:grid-cols-3">
          {rows.map((r) => {
            const p = players.get(r.playerId);
            const t = teams.get(r.teamId);
            return (
              <li key={r.saleId} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2">
                <span className="relative size-10 shrink-0 overflow-hidden rounded-lg ring-1 ring-white/10">
                  <PlayerPhoto src={p?.photo ?? null} name={p?.name ?? r.playerId} sizes="48px" stage framing={p?.framing} zoom={false} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold uppercase">{p?.name ?? r.playerId}</span>
                  <span className="flex items-center gap-1.5 truncate text-[11px] text-white/55">
                    {t && <TeamLogo team={t} className="size-4 text-[6px]" />}
                    {t?.name ?? r.teamId} · <b className="text-gold-light tabular-nums">{inr(r.price)}</b>
                  </span>
                </span>
                <button
                  type="button"
                  disabled={!canCorrect}
                  onClick={() => onCorrect({ saleId: r.saleId, playerId: r.playerId, teamId: r.teamId, price: r.price, at: r.at })}
                  className="btn-ghost h-9 shrink-0 px-3 text-xs"
                >
                  <Pencil className="size-3.5" aria-hidden="true" /> Correct / Undo
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Start and complete are super-admin actions; any auctioneer can pause and resume. */
function StatusControls({
  status,
  busy,
  superAdmin,
  poolReady,
  onAction,
}: {
  status: AuctionSnapshot["status"];
  busy: boolean;
  superAdmin: boolean;
  poolReady: boolean;
  onAction: (a: "start" | "pause" | "resume" | "complete") => void;
}) {
  return (
    <>
      {status === "NOT_STARTED" && superAdmin && (
        <button type="button" disabled={busy || !poolReady} title={poolReady ? undefined : "Load the Victory Cup pool first."} onClick={() => onAction("start")} className="btn-gold">
          <Play className="size-4" aria-hidden="true" /> Start auction
        </button>
      )}
      {status === "ACTIVE" && (
        <button type="button" disabled={busy} onClick={() => onAction("pause")} className="btn-ghost">
          <Pause className="size-4" aria-hidden="true" /> Pause
        </button>
      )}
      {status === "PAUSED" && (
        <button type="button" disabled={busy} onClick={() => onAction("resume")} className="btn-gold">
          <Play className="size-4" aria-hidden="true" /> Resume
        </button>
      )}
      {(status === "ACTIVE" || status === "PAUSED") && superAdmin && (
        <button type="button" disabled={busy} onClick={() => onAction("complete")} className="btn-ghost">
          <Trophy className="size-4" aria-hidden="true" /> Complete
        </button>
      )}
    </>
  );
}

function Stats({ s }: { s: AuctionSnapshot }) {
  const items: [string, string][] = [
    ["AUCTION PLAYERS", String(s.counts.pool)],
    ["SOLD", String(s.counts.sold)],
    ["REMAINING", String(s.counts.available)],
    ["UNSOLD", String(s.counts.unsold)],
    ["SLOTS FILLED", `${s.counts.filledSlots} / ${s.counts.totalSlots}`],
    ["SQUAD MEMBERS", `${s.counts.squadMembers} / ${s.counts.squadCapacity}`],
    ["TOTAL SPENT", inr(s.counts.spent)],
    ["PURSES LEFT", inr(s.counts.combinedRemaining)],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-2xl border border-white/10 bg-[#0b1222]/80 px-4 py-3">
          <dt className="text-[10px] font-bold tracking-[0.18em] text-white/45">{label}</dt>
          <dd className="mt-1 text-2xl font-black tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SetupPanel({ s, busy, superAdmin, onLoad }: { s: AuctionSnapshot; busy: boolean; superAdmin: boolean; onLoad: () => void }) {
  const loaded = s.tournament === TOURNAMENT_ID && s.counts.pool > 0;
  // Until the Victory Cup pool is loaded, show the teams and icons that loading will write.
  const icons = loaded
    ? s.teams.map((t) => ({ id: t.id, team: t, short: t.short, icon: t.icon?.name ?? "—" }))
    : configTeams.map((t) => ({ id: t.slug, team: { name: t.name, logo: t.logo ?? "", monogram: t.monogram }, short: t.short, icon: t.icon }));
  const needed = s.teams.length * s.rules.playersPerTeam;
  const r = s.rules;
  return (
    <section className="rounded-2xl border border-gold/30 bg-gold/[0.06] p-4">
      <h2 className="section-title">SET UP</h2>
      {loaded ? (
        <p className="mt-2 text-sm text-white/75">
          Rules in the database: {s.teams.length} teams · {r.playersPerTeam} auction players each + 1 pre-assigned icon · purse {inr(r.teamBudget)} · base {inr(r.minimumBid)} · bids +
          {inr(r.bidIncrementSmall)} up to {inr(r.bidIncrementThreshold)}, then +{inr(r.bidIncrementLarge)}.
        </p>
      ) : (
        <p className="mt-2 text-sm text-white/75">
          Loading the pool copies the {victoryCup.totalPlayers} Victory Cup players (name, role, photo) from the player sheet, sets up the {victoryCup.totalTeams} teams with their
          icon players, and writes the auction rules. Everything is locked when the auction starts.
        </p>
      )}
      <p className="mt-1 text-sm text-white/75">
        Pool: <b className={loaded && s.counts.pool === needed ? "text-emerald-300" : "text-amber-300"}>{loaded ? s.counts.pool : 0}</b> of{" "}
        {loaded ? needed : victoryCup.totalPlayers} auction players · {victoryCup.iconPlayers} icon players · {victoryCup.totalPlayers + victoryCup.iconPlayers} squad members in all.
      </p>
      {superAdmin ? (
        <button type="button" disabled={busy} onClick={onLoad} className="btn-gold mt-3">
          <RefreshCw className="size-4" aria-hidden="true" /> {loaded ? "Reload Victory Cup pool" : "Load Victory Cup pool"}
        </button>
      ) : (
        <p className="mt-3 text-xs text-white/50">A super admin loads the pool and starts the auction.</p>
      )}
      <h3 className="mt-5 text-[11px] font-bold tracking-[0.2em] text-white/50">ICON PLAYERS (PRE-ASSIGNED, NOT AUCTIONED)</h3>
      <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {icons.map((t) => (
          <li key={t.id} className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-sm">
            <TeamLogo team={t.team} className="size-7 text-xs" />
            <span className="min-w-0 truncate font-bold">{t.short}</span>
            <span className="ml-auto truncate text-gold-light">{t.icon}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PlayerSelector({ s, teams, disabled, locked, onSelect }: { s: AuctionSnapshot; teams: Map<string, AuctionTeamView>; disabled: boolean; locked: boolean; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof STATUS_FILTERS)[number]>("AVAILABLE");
  const list = useMemo(() => {
    const q = normalizeForSearch(query);
    return s.players.filter((p) => (filter === "ALL" || p.status === filter) && (!q || normalizeForSearch(p.name).includes(q)));
  }, [s.players, query, filter]);
  const counts = { ALL: s.players.length, AVAILABLE: s.counts.available, UNSOLD: s.counts.unsold, SOLD: s.counts.sold };

  return (
    <section aria-labelledby="selector-heading" className="flex max-h-[760px] flex-col rounded-2xl border border-white/10 bg-[#0b1222]/80">
      <div className="space-y-3 border-b border-white/10 p-4">
        <h2 id="selector-heading" className="section-title">SELECT PLAYER</h2>
        {locked && <p className="text-[11px] text-amber-200/80">Bids are open on the player on screen: sell or undo the bids before moving on.</p>}
        <label className="flex h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 focus-within:border-gold">
          <Search className="size-4 text-gold" aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" aria-label="Search players" className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
        <div className="flex gap-1.5" role="group" aria-label="Filter by status">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn("rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-wide", filter === f ? "border-gold bg-gold text-[#111827]" : "border-white/15 text-white/70 hover:border-gold/50")}
            >
              {f} <span className="opacity-60">{counts[f]}</span>
            </button>
          ))}
        </div>
      </div>
      <ul className="flex-1 overflow-y-auto p-2" aria-label="Players">
        {list.length === 0 && <li className="p-6 text-center text-sm text-white/40">No players match.</li>}
        {list.map((p) => {
          const selectable = p.status !== "SOLD";
          const current = p.id === s.currentPlayerId;
          return (
            <li key={p.id}>
              <button
                type="button"
                disabled={!selectable || disabled || current}
                onClick={() => onSelect(p.id)}
                aria-current={current ? "true" : undefined}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors disabled:cursor-default",
                  current ? "bg-gold/15 ring-1 ring-gold/50" : selectable && !disabled ? "hover:bg-white/5" : "",
                )}
              >
                <span className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-[#0b1220] ring-1 ring-white/10">
                  <PlayerPhoto src={p.photo} name={p.name} sizes="48px" stage framing={p.framing} zoom={false} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold uppercase">{p.name}</span>
                  <span className="block text-[10px] font-bold tracking-[0.14em] text-gold-light/70">
                    <span className="text-white/40 tabular-nums">#{p.order}</span> {roleText(p.role)}
                  </span>
                </span>
                <PlayerStatus p={p} team={p.teamId ? teams.get(p.teamId) : undefined} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PlayerStatus({ p, team }: { p: AuctionPlayerView; team?: AuctionTeamView }) {
  if (p.status === "SOLD") return <span className="text-right text-[10px] font-bold leading-tight text-white/50">{team?.name ?? "SOLD"}<br />{inr(p.price ?? 0)}</span>;
  if (p.status === "UNSOLD") return <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">UNSOLD{p.unsoldCount > 1 ? ` ×${p.unsoldCount}` : ""}</span>;
  return <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">AVAILABLE</span>;
}

/** Players in auction order; the next player is the next AVAILABLE one, then UNSOLD ones for a later round. */
function neighbours(order: AuctionPlayerView[], index: number) {
  const open = (p: AuctionPlayerView) => p.status !== "SOLD";
  const after = [...order.slice(index + 1), ...order.slice(0, Math.max(0, index))];
  const next = after.find((p) => p.status === "AVAILABLE") ?? after.find((p) => p.status === "UNSOLD") ?? null;
  const prev = index > 0 ? [...order.slice(0, index)].reverse().find(open) ?? null : null;
  return { next, prev };
}

const BID_BLOCK: Partial<Record<SaleRejection, (t: AuctionTeamView) => string>> = {
  ALREADY_LEADING: () => "HIGHEST BID",
  TEAM_FULL: () => "SQUAD FULL",
  INSUFFICIENT_BUDGET: (t) => `MAX ${inr(t.maxNextPrice)}`,
  RESERVE_VIOLATION: (t) => (t.maxNextPrice ? `MAX ${inr(t.maxNextPrice)}` : "NO PURSE"),
  PRICE_ABOVE_MAXIMUM: () => "OVER LIMIT",
};

function BiddingPanel({
  s,
  current,
  teams,
  busy,
  onSelect,
  onBid,
  onManualBid,
  onUndoBid,
  onSell,
  onUnsold,
}: {
  s: AuctionSnapshot;
  current: AuctionPlayerView | null;
  teams: Map<string, AuctionTeamView>;
  busy: boolean;
  onSelect: (player: AuctionPlayerView) => void;
  onBid: (team: AuctionTeamView, amount: number) => Promise<boolean>;
  onManualBid: ManualBidHandler;
  onUndoBid: (bidId: string) => void;
  onSell: () => void;
  onUnsold: () => void;
}) {
  const order = useMemo(() => [...s.players].sort((a, b) => a.order - b.order), [s.players]);
  const active = s.status === "ACTIVE";
  const b = s.bidding;
  const bidsOpen = b.open && b.bids.length > 0;

  if (!current) {
    const first = order.find((p) => p.status === "AVAILABLE") ?? order.find((p) => p.status === "UNSOLD");
    return (
      <section className="grid min-h-[420px] place-items-center rounded-2xl border border-dashed border-white/15 bg-[#0b1222]/60 p-8 text-center">
        <div>
          <Gavel className="mx-auto size-10 text-gold/70" aria-hidden="true" />
          <p className="mt-4 text-lg font-bold">No player on screen</p>
          <p className="mt-1 text-sm text-white/55">
            {active ? "Pick a player from the list, or put up the next one in auction order." : "Players can be put up once the auction is running."}
          </p>
          <button type="button" disabled={!active || busy || !first} onClick={() => first && onSelect(first)} className="btn-gold mt-5">
            {first ? `Put up ${first.name}` : order.length ? "No players left" : "Pool not loaded yet"}
          </button>
        </div>
      </section>
    );
  }

  const index = order.findIndex((p) => p.id === current.id);
  const { next, prev } = neighbours(order, index);
  const canMove = active && !busy && !bidsOpen;
  const moveHint = bidsOpen ? "Finish this player first: sell to the highest bidder or undo the bids." : !active ? "The auction is not running." : undefined;
  const soldTeam = current.teamId ? teams.get(current.teamId) : undefined;
  const leader = b.highest ? teams.get(b.highest.teamId) : undefined;

  return (
    <section aria-labelledby="bidding-heading" className="grid gap-5 rounded-2xl border border-white/10 bg-[#0b1222]/80 p-5 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
      <div>
        <h2 id="bidding-heading" className="section-title flex items-center justify-between gap-2 whitespace-nowrap">
          ON SCREEN
          <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] tracking-[0.14em] whitespace-nowrap text-white tabular-nums">
            PLAYER {index + 1} / {order.length}
          </span>
        </h2>
        <div className="relative mx-auto mt-3 aspect-[4/5] w-full max-w-72 overflow-hidden rounded-2xl bg-[#0b1220] ring-2 ring-gold/60 lg:max-w-none">
          <PlayerPhoto src={current.photo} name={current.name} sizes="288px" stage framing={current.framing} />
        </div>
        <p className="mt-3 text-2xl leading-tight font-black uppercase">{current.name}</p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs font-bold tracking-[0.18em] text-gold-light">
          {roleText(current.role)} <PlayerStatus p={current} team={soldTeam} />
        </p>
        <p className="mt-2 text-xs font-semibold text-white/55">
          Base price <b className="text-white tabular-nums">{inr(current.basePrice)}</b>
          {b.lotNumber > 0 && <span className="text-white/35"> · lot {b.lotNumber}</span>}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" disabled={!canMove || !prev} title={moveHint} onClick={() => prev && onSelect(prev)} className="btn-ghost justify-center">
            <ChevronLeft className="size-4" aria-hidden="true" /> Previous
          </button>
          <button type="button" disabled={!canMove || !next} title={moveHint} onClick={() => next && onSelect(next)} className="btn-ghost justify-center">
            Next <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
        {bidsOpen && <p className="mt-2 text-[11px] text-white/45">{moveHint}</p>}
      </div>

      {current.status === "SOLD" ? (
        <div className="grid place-items-center rounded-2xl bg-gold/10 p-6 text-center">
          <div>
            <p className="text-sm font-extrabold tracking-[0.3em] text-gold-light">SOLD</p>
            {soldTeam && <TeamLogo team={soldTeam} className="mx-auto mt-3 size-16 text-lg" />}
            <p className="mt-3 text-2xl font-black">{soldTeam?.name}</p>
            <p className="mt-1 text-4xl font-black text-gold-light tabular-nums">{inr(current.price ?? 0)}</p>
            <button type="button" disabled={!canMove || !next} onClick={() => next && onSelect(next)} className="btn-gold mt-5">
              Next player <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : !b.open ? (
        <div className="grid place-items-center rounded-2xl bg-white/[0.04] p-6 text-center">
          <div>
            <p className={cn("text-sm font-extrabold tracking-[0.3em]", current.status === "UNSOLD" ? "text-amber-200" : "text-white/70")}>
              {current.status === "UNSOLD" ? "UNSOLD · BACK IN THE POOL" : "BIDDING CLOSED"}
            </p>
            <p className="mt-2 text-sm text-white/55">
              {current.status === "UNSOLD" ? "Put up the next player, or this one again later for a second round." : "Put this player up again to reopen bidding."}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button type="button" disabled={!active || busy} onClick={() => onSelect(current)} className="btn-ghost">
                <RotateCcw className="size-4" aria-hidden="true" /> Put up again
              </button>
              <button type="button" disabled={!canMove || !next} onClick={() => next && onSelect(next)} className="btn-gold">
                Next player <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        // Keyed by lot: a fresh team choice for every bidding round.
        <BidDesk key={b.lotId} s={s} current={current} leader={leader} busy={busy} onBid={onBid} onManualBid={onManualBid} onUndoBid={onUndoBid} onSell={onSell} onUnsold={onUnsold} />
      )}
    </section>
  );
}

type ManualBidHandler = (team: AuctionTeamView, amount: number, expectedHighest: number | null, idempotencyKey: string) => Promise<CommandResult | null>;

/** Why a typed manual amount cannot be bid, in the auctioneer's terms (the server re-checks everything). */
function manualBidProblem(rejection: SaleRejection, amount: number, next: number, s: AuctionSnapshot, team: AuctionTeamView): string {
  if (rejection === "BID_TOO_LOW" || rejection === "PRICE_BELOW_MINIMUM") return `Too low: the bid must be at least ${inr(next)}.`;
  if (rejection === "PRICE_NOT_ON_LADDER") {
    const below = ladderFloor(s.rules, amount);
    const options = [below, nextBid(s.rules, below)].filter((x) => x >= next && x <= team.maxNextPrice);
    if (options.length) return `${inr(amount)} is not a step on the bid ladder. Use ${options.map((x) => inr(x)).join(" or ")}.`;
  }
  return describeRejection(rejection, s.rules, teamPosition(s.rules, { initialBudget: team.initialBudget, spent: team.spent, purchased: team.purchased }));
}

function BidDesk({
  s,
  current,
  leader,
  busy,
  onBid,
  onManualBid,
  onUndoBid,
  onSell,
  onUnsold,
}: {
  s: AuctionSnapshot;
  current: AuctionPlayerView;
  leader: AuctionTeamView | undefined;
  busy: boolean;
  onBid: (team: AuctionTeamView, amount: number) => Promise<boolean>;
  onManualBid: ManualBidHandler;
  onUndoBid: (bidId: string) => void;
  onSell: () => void;
  onUnsold: () => void;
}) {
  const b = s.bidding;
  const active = s.status === "ACTIVE";
  const [teamId, setTeamId] = useState<string | null>(null);
  const amount = b.nextAmount ?? current.basePrice;
  const blocks = useMemo(
    () =>
      new Map(
        s.teams.map((t) => [
          t.id,
          checkBid({
            rules: s.rules,
            status: s.status,
            currentPlayerId: s.currentPlayerId,
            lotOpen: b.open,
            player: { id: current.id, status: current.status, basePrice: current.basePrice },
            highest: b.highest,
            teamId: t.id,
            team: { initialBudget: t.initialBudget, spent: t.spent, purchased: t.purchased },
            amount,
          }),
        ]),
      ),
    [s, b, current, amount],
  );
  const team = teamId ? s.teams.find((t) => t.id === teamId) ?? null : null;
  const blocked = team ? blocks.get(team.id) ?? null : null;
  const canBid = active && !busy && !!team && !blocked;

  async function confirmBid() {
    if (!team || !canBid) return;
    if (await onBid(team, amount)) setTeamId(null); // the next bid needs a fresh choice of team
  }

  // Manual bid: a typed amount for the team selected above. Shown here for guidance only; the server decides.
  const [manual, setManual] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ teamId: string; amount: number; expectedHighest: number | null; key: string } | null>(null);
  const submitting = useRef(false);
  const highest = b.highest?.amount ?? null;
  const typed = manual.replace(/[₹,\s]/g, "");
  const manualAmount = /^\d{1,9}$/.test(typed) ? Number(typed) : null;
  const manualRejection =
    team && manualAmount !== null
      ? checkManualBid({
          rules: s.rules,
          status: s.status,
          currentPlayerId: s.currentPlayerId,
          lotOpen: b.open,
          player: { id: current.id, status: current.status, basePrice: current.basePrice },
          highest: b.highest,
          teamId: team.id,
          team: { initialBudget: team.initialBudget, spent: team.spent, purchased: team.purchased },
          amount: manualAmount,
          expectedHighest: highest,
        })
      : null;
  const manualReady = active && !busy && !!team && manualAmount !== null && !manualRejection;
  const [manualTone, manualText] = (
    manualError
      ? ["error", manualError]
      : !typed
        ? ["hint", `Type any ladder step from ${inr(amount)} up to the team's maximum, choose the team above, then confirm.`]
        : manualAmount === null
          ? ["error", "Digits only: whole rupees, without decimals, signs or letters."]
          : !team
            ? ["hint", `Choose the team bidding ${inr(manualAmount)} above.`]
            : manualRejection
              ? ["error", manualBidProblem(manualRejection, manualAmount, amount, s, team)]
              : ["ok", `${team.name} bids ${inr(manualAmount)} and would have ${inr(team.remaining - manualAmount)} left if they win.`]
  ) as ["hint" | "error" | "ok", string];

  function openManualConfirm(e: FormEvent) {
    e.preventDefault();
    if (!manualReady || !team || manualAmount === null) return;
    setConfirming({ teamId: team.id, amount: manualAmount, expectedHighest: highest, key: crypto.randomUUID() });
  }

  const confirmTeam = confirming ? s.teams.find((t) => t.id === confirming.teamId) ?? null : null;
  const moved = !!confirming && highest !== confirming.expectedHighest;

  async function confirmManualBid() {
    if (!confirming || !confirmTeam || moved || submitting.current || busy) return; // one request per confirmation, even on a double-click
    submitting.current = true;
    try {
      const result = await onManualBid(confirmTeam, confirming.amount, confirming.expectedHighest, confirming.key);
      setConfirming(null);
      if (result?.ok) {
        setManual("");
        setManualError(null);
        setTeamId(null); // as after a ladder bid: the next bid needs a fresh choice of team
      } else if (result) {
        setManualError(result.message); // the amount stays, with the server's reason
      }
    } finally {
      submitting.current = false;
    }
  }

  return (
    <div className="flex min-w-0 flex-col">
      <div className={cn("flex flex-wrap items-end justify-between gap-4 rounded-2xl p-4", b.highest ? "bg-gold/10 ring-1 ring-gold/40" : "bg-white/[0.04]")} aria-live="polite">
        <div>
          <p className="text-[11px] font-bold tracking-[0.2em] text-white/55">{b.highest ? "HIGHEST BID" : "OPENING BID"}</p>
          <p className="text-5xl leading-none font-black text-gold-light tabular-nums">{inr(b.highest?.amount ?? current.basePrice)}</p>
          <p className="mt-2 flex items-center gap-2 text-sm font-bold">
            {leader ? (
              <>
                <TeamLogo team={leader} className="size-6 text-[8px]" /> {leader.name}
              </>
            ) : (
              <span className="text-white/55">No bids yet</span>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] font-bold tracking-[0.2em] text-white/55">{b.highest ? "NEXT BID" : "FIRST BID"}</p>
          <p className="text-3xl font-black tabular-nums">{inr(amount)}</p>
          <p className="text-[11px] text-white/45">
            +{inr(s.rules.bidIncrementSmall)} up to {inr(s.rules.bidIncrementThreshold)}, then +{inr(s.rules.bidIncrementLarge)}
          </p>
        </div>
      </div>

      <fieldset disabled={!active || busy} className="mt-4">
        <legend className="text-[11px] font-bold tracking-[0.2em] text-white/50">BIDDING TEAM</legend>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Bidding team">
          {s.teams.map((t) => {
            const block = blocks.get(t.id) ?? null;
            const isLeader = b.highest?.teamId === t.id;
            const selected = t.id === teamId;
            const reason = block ? (BID_BLOCK[block]?.(t) ?? null) : null;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={!!block}
                onClick={() => {
                  setTeamId(t.id);
                  setManualError(null);
                }}
                className={cn(
                  "relative flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition-colors disabled:cursor-not-allowed",
                  isLeader ? "border-gold bg-gold/15" : selected ? "border-emerald-300 bg-emerald-400/15" : "border-white/10 bg-white/[0.03] hover:border-gold/50",
                  block && !isLeader && "opacity-40",
                )}
              >
                <TeamLogo team={t} className="size-10 text-xs" />
                <span className="w-full truncate text-xs font-black">{t.short}</span>
                <span className="text-[10px] font-semibold text-white/60 tabular-nums">
                  {inr(t.remaining)} · {t.purchased}/{s.rules.playersPerTeam}
                </span>
                <span className={cn("text-[10px] font-bold tracking-wider tabular-nums", isLeader ? "text-gold-light" : block ? "text-red-200" : "text-white/40")}>
                  {reason ?? `MAX ${inr(t.maxNextPrice)}`}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <p className={cn("mt-3 min-h-5 text-sm font-semibold", blocked ? "text-red-300" : "text-white/60")} aria-live="polite">
        {!active
          ? "Bidding is paused. Resume the auction to continue."
          : !team
            ? "Choose the team that is bidding, then confirm."
            : blocked
              ? describeRejection(blocked, s.rules, teamPosition(s.rules, { initialBudget: team.initialBudget, spent: team.spent, purchased: team.purchased }))
              : `${team.name} bids ${inr(amount)} and would have ${inr(team.remaining - amount)} left if they win.`}
      </p>

      <button type="button" disabled={!canBid} onClick={confirmBid} className="btn-gold mt-3 h-14 justify-center text-lg">
        <Gavel className="size-5" aria-hidden="true" />
        {b.highest ? "CONFIRM BID" : "START BIDDING"} {inr(amount)}
        {team ? ` — ${team.short}` : ""}
      </button>

      <form noValidate onSubmit={openManualConfirm} aria-labelledby="manual-bid-heading" className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 id="manual-bid-heading" className="text-[11px] font-bold tracking-[0.2em] text-white/50">
            MANUAL BID
          </h3>
          <p className="text-[11px] text-white/45 tabular-nums">
            Highest {highest === null ? "—" : inr(highest)} · next automatic {inr(amount)}
            {team ? ` · ${team.short} max ${inr(team.maxNextPrice)}` : ""}
          </p>
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <label className="relative block">
            <span className="sr-only">Manual bid amount in rupees</span>
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-lg font-black text-gold-light">
              ₹
            </span>
            <input
              value={manual}
              onChange={(e) => {
                setManual(e.target.value.slice(0, 12));
                setManualError(null);
              }}
              onBlur={() => {
                if (manualAmount !== null) setManual(manualAmount.toLocaleString("en-IN"));
              }}
              inputMode="numeric"
              pattern="[0-9,]*"
              autoComplete="off"
              enterKeyHint="done"
              placeholder={amount.toLocaleString("en-IN")}
              disabled={!active || busy}
              aria-invalid={manualTone === "error"}
              aria-describedby="manual-bid-status"
              className="h-12 w-full rounded-xl border border-white/15 bg-[#060a14] pr-3 pl-8 text-xl font-black tabular-nums outline-none placeholder:text-white/25 focus:border-gold disabled:opacity-50"
            />
          </label>
          <button type="submit" disabled={!manualReady} className="btn-ghost h-auto min-h-12 justify-center border-gold/60 py-2 text-gold-light">
            <Gavel className="size-4 shrink-0" aria-hidden="true" />
            CONFIRM MANUAL BID{manualAmount !== null ? ` ${inr(manualAmount)}` : ""}
            {team ? ` — ${team.short}` : ""}
          </button>
        </div>
        <p
          id="manual-bid-status"
          aria-live="polite"
          className={cn("mt-2 min-h-5 text-sm font-semibold", manualTone === "error" ? "text-red-300" : manualTone === "ok" ? "text-emerald-200" : "text-white/50")}
        >
          {manualText}
        </p>
      </form>

      <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <button type="button" disabled={!active || busy || !b.highest} onClick={onSell} className="btn-ghost h-12 justify-center border-gold/60 text-gold-light">
          <Trophy className="size-4" aria-hidden="true" />
          {b.highest && leader ? `SOLD to ${leader.short} · ${inr(b.highest.amount)}` : "SOLD"}
        </button>
        <button type="button" disabled={(s.status !== "ACTIVE" && s.status !== "PAUSED") || busy || !b.highest} onClick={() => b.highest && onUndoBid(b.highest.bidId)} className="btn-ghost h-12 justify-center">
          <Undo2 className="size-4" aria-hidden="true" /> Undo last bid
        </button>
        <button type="button" disabled={!active || busy || b.bids.length > 0} title={b.bids.length ? "Only possible when nobody has bid." : undefined} onClick={onUnsold} className="btn-ghost h-12 justify-center">
          <UserX className="size-4" aria-hidden="true" /> Unsold
        </button>
      </div>

      <div className="mt-4 rounded-xl bg-white/[0.03] p-3">
        <h3 className="text-[11px] font-bold tracking-[0.2em] text-white/50">BIDS ON THIS PLAYER · {b.bids.length}</h3>
        <ol className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1 text-sm">
          {!b.bids.length && <li className="text-white/35">No bids yet.</li>}
          {b.bids.map((bid, i) => {
            const t = s.teams.find((x) => x.id === bid.teamId);
            return (
              <li key={bid.bidId} className={cn("flex items-center gap-2", i > 0 && "text-white/55")}>
                <span className="w-16 font-black tabular-nums">{inr(bid.amount)}</span>
                {t && <TeamLogo team={t} className="size-5 text-[7px]" />}
                <span className="min-w-0 flex-1 truncate font-semibold">{t?.name ?? bid.teamId}</span>
                <span className="text-[11px] text-white/35 tabular-nums">{new Date(bid.at).toLocaleTimeString("en-IN", { hour12: false })}</span>
              </li>
            );
          })}
        </ol>
      </div>

      <AnimatePresence>
        {confirming && confirmTeam && (
          <Modal title="CONFIRM MANUAL BID" onClose={() => setConfirming(null)} busy={busy}>
            <div className="flex items-center gap-4">
              <span className="relative size-16 shrink-0 overflow-hidden rounded-xl ring-1 ring-gold/50">
                <PlayerPhoto src={current.photo} name={current.name} sizes="64px" stage framing={current.framing} zoom={false} />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-[0.2em] text-white/55">PLAYER</p>
                <p className="truncate text-xl font-black uppercase">{current.name}</p>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-3 rounded-2xl bg-white/[0.05] p-4">
              <TeamLogo team={confirmTeam} className="size-12 text-sm" />
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-[0.2em] text-white/55">BIDDING TEAM</p>
                <p className="text-lg leading-tight font-black break-words">{confirmTeam.name}</p>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-white/[0.05] p-3">
                <dt className="text-[11px] font-bold tracking-[0.2em] text-white/55">CURRENT HIGHEST BID</dt>
                <dd className="mt-1 text-2xl font-black tabular-nums">{confirming.expectedHighest === null ? "No bids" : inr(confirming.expectedHighest)}</dd>
              </div>
              <div className="rounded-2xl bg-gold/15 p-3 ring-1 ring-gold/60">
                <dt className="text-[11px] font-bold tracking-[0.2em] text-gold-light">NEW MANUAL BID</dt>
                <dd className="mt-1 text-3xl font-black text-gold-light tabular-nums">{inr(confirming.amount)}</dd>
              </div>
            </dl>
            {moved ? (
              <p className="mt-3 text-sm font-semibold text-red-300" role="alert">
                The highest bid is now {highest === null ? "gone" : inr(highest)}. Cancel and check the amount before bidding again.
              </p>
            ) : (
              <p className="mt-3 text-sm text-white/70">
                {confirmTeam.name} would have <b>{inr(confirmTeam.remaining - confirming.amount)}</b> left if they win.
              </p>
            )}
            <DialogButtons busy={busy} disabled={moved} confirmLabel={`CONFIRM ${inr(confirming.amount)}`} onCancel={() => setConfirming(null)} onConfirm={() => void confirmManualBid()} />
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
}

const STATE_STYLE: Record<SaleState, string> = {
  ACTIVE: "bg-emerald-400/15 text-emerald-200",
  ACTIVE_CORRECTED: "bg-gold/20 text-gold-light",
  CORRECTED: "bg-white/10 text-white/55",
  UNDONE: "bg-red-500/15 text-red-200",
  REVERSED: "bg-white/10 text-white/55",
};

/** Auction History & Corrections: every sale with its correction state, plus unsold players to reopen. */
function CorrectionsPanel({
  s,
  detail,
  players,
  teams,
  superAdmin,
  canCorrect,
  onCorrect,
  onReopen,
}: {
  s: AuctionSnapshot;
  detail: AuctionAdminDetail | null;
  players: Map<string, AuctionPlayerView>;
  teams: Map<string, AuctionTeamView>;
  superAdmin: boolean;
  canCorrect: boolean;
  onCorrect: (sale: CorrectableSale) => void;
  onReopen: (player: AuctionPlayerView) => void;
}) {
  const [query, setQuery] = useState("");
  const [onlyActive, setOnlyActive] = useState(false);
  const history = useMemo(() => (detail ? saleHistory(detail) : []), [detail]);
  const q = normalizeForSearch(query);
  const rows = history.filter(
    (h) =>
      (!onlyActive || h.state === "ACTIVE" || h.state === "ACTIVE_CORRECTED") &&
      (!q || normalizeForSearch(players.get(h.playerId)?.name ?? "").includes(q) || normalizeForSearch(teams.get(h.teamId)?.name ?? "").includes(q)),
  );
  const unsold = s.players.filter((p) => p.status === "UNSOLD");
  const running = s.status === "ACTIVE" || s.status === "PAUSED";
  const time = (at: string) => new Date(at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

  return (
    <section id="history" aria-labelledby="corrections-heading" className="scroll-mt-14 rounded-2xl border border-white/10 bg-[#0b1222]/80 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="corrections-heading" className="section-title">AUCTION HISTORY &amp; CORRECTIONS</h2>
        <span className="text-xs text-white/45">
          {history.filter((h) => h.state === "ACTIVE" || h.state === "ACTIVE_CORRECTED").length} active · {history.filter((h) => h.endedBy || h.state === "REVERSED").length} reversed ·{" "}
          {detail?.corrections.length ?? 0} corrections
        </span>
        <div className="ml-auto flex items-center gap-2">
          <label className="flex h-9 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 focus-within:border-gold">
            <Search className="size-4 text-gold" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Player or team" aria-label="Search sales" className="w-36 bg-transparent text-sm outline-none" />
          </label>
          <button type="button" aria-pressed={onlyActive} onClick={() => setOnlyActive((v) => !v)} className={cn("rounded-full border px-3 py-1.5 text-[11px] font-bold", onlyActive ? "border-gold bg-gold text-[#111827]" : "border-white/15 text-white/70")}>
            ACTIVE ONLY
          </button>
        </div>
      </div>
      {!superAdmin ? (
        <p className="mt-2 text-xs text-white/45">Read-only: corrections and reopening players are super-admin actions.</p>
      ) : (
        !running && <p className="mt-2 text-xs text-white/45">{s.status === "COMPLETED" ? "The auction is completed: no more corrections." : "Corrections open once the auction starts."}</p>
      )}

      <div className="mt-3 grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="md:overflow-x-auto">
          <table className="block w-full text-sm md:table md:min-w-[640px]">
            <thead className="hidden md:table-header-group">
              <tr className="text-left text-[10px] font-bold tracking-[0.16em] text-white/45">
                <th className="py-2 pr-2">PLAYER</th>
                <th className="py-2 pr-2">TEAM</th>
                <th className="py-2 pr-2 text-right">PRICE</th>
                <th className="py-2 pr-2">TIME</th>
                <th className="py-2 pr-2">STATUS</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {!rows.length && (
                <tr className="block md:table-row">
                  <td colSpan={6} className="block py-6 text-center text-white/40 md:table-cell">
                    {history.length ? "No sales match." : "No sales yet."}
                  </td>
                </tr>
              )}
              {rows.map((h) => {
                const player = players.get(h.playerId);
                const team = teams.get(h.teamId);
                const live = h.state === "ACTIVE" || h.state === "ACTIVE_CORRECTED";
                return (
                  <tr key={h.saleId} className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-white/5 py-3 align-top md:table-row md:py-0", !live && "text-white/45")}>
                    <td className="md:py-2 md:pr-2">
                      <span className="flex items-center gap-2">
                        <span className="relative size-8 shrink-0 overflow-hidden rounded-lg ring-1 ring-white/10">
                          <PlayerPhoto src={player?.photo ?? null} name={player?.name ?? h.playerId} sizes="40px" stage framing={player?.framing} zoom={false} />
                        </span>
                        <span className={cn("font-bold uppercase", !live && "line-through decoration-white/30")}>{player?.name ?? h.playerId}</span>
                      </span>
                    </td>
                    <td className="order-3 md:order-none md:py-2 md:pr-2">
                      <span className="flex items-center gap-2">
                        {team && <TeamLogo team={team} className="size-6 text-[8px]" />}
                        {team?.name ?? h.teamId}
                      </span>
                    </td>
                    <td className="order-2 self-center text-right font-black tabular-nums md:order-none md:py-2 md:pr-2">{inr(h.price)}</td>
                    <td className="order-4 text-right tabular-nums text-white/55 md:order-none md:py-2 md:pr-2 md:text-left">
                      {time(h.at)}
                      <span className="block text-[10px] text-white/35">by {h.adminId}</span>
                    </td>
                    <td className="order-5 col-span-2 md:order-none md:py-2 md:pr-2">
                      <span className={cn("inline-block rounded-full px-2 py-0.5 text-[10px] font-black tracking-wider", STATE_STYLE[h.state])}>{SALE_STATE_LABEL[h.state]}</span>
                      {h.endedBy && (
                        <span className="mt-1 block max-w-[260px] text-[11px] text-white/50">
                          {CORRECTION_LABEL[h.endedBy.action]}
                          {h.endedBy.toTeamId && ` → ${teams.get(h.endedBy.toTeamId)?.name} ${inr(h.endedBy.toPrice ?? 0)}`} · {h.endedBy.adminId}: “{h.endedBy.reason}”
                        </span>
                      )}
                      {!h.endedBy && h.reversedAt && <span className="mt-1 block max-w-[260px] text-[11px] text-white/50">{h.reversedBy}: “{h.reversalReason}”</span>}
                      {h.createdBy && (
                        <span className="mt-1 block text-[11px] text-gold-light/70">
                          Corrected from {teams.get(h.createdBy.fromTeamId ?? "")?.name} {inr(h.createdBy.fromPrice ?? 0)}
                        </span>
                      )}
                    </td>
                    <td className={cn("order-6 col-span-2 md:order-none md:py-2 md:text-right", !live && "hidden md:table-cell")}>
                      {live && (
                        <button
                          type="button"
                          disabled={!canCorrect}
                          onClick={() => onCorrect({ saleId: h.saleId, playerId: h.playerId, teamId: h.teamId, price: h.price, at: h.at })}
                          className="btn-ghost h-8 px-2.5 text-xs"
                        >
                          <Pencil className="size-3.5" aria-hidden="true" /> Correct / Undo
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl bg-white/[0.03] p-3">
          <h3 className="text-[11px] font-bold tracking-[0.2em] text-white/50">UNSOLD PLAYERS · {unsold.length}</h3>
          <p className="mt-1 text-[11px] text-white/40">Unsold players can be put up again at any time (second round). Reopen marks one AVAILABLE again.</p>
          <ul className="mt-2 max-h-[360px] space-y-1.5 overflow-y-auto pr-1">
            {!unsold.length && <li className="text-sm text-white/35">None.</li>}
            {unsold.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-lg bg-white/[0.04] px-2 py-1.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold uppercase">{p.name}</span>
                  <span className="block text-[10px] font-bold tracking-wider text-amber-200/70">UNSOLD{p.unsoldCount > 1 ? ` ×${p.unsoldCount}` : ""}</span>
                </span>
                <button type="button" disabled={!canCorrect} onClick={() => onReopen(p)} className="btn-ghost h-8 px-2.5 text-xs">
                  <RotateCcw className="size-3.5" aria-hidden="true" /> Reopen
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

const EVENT_TEXT: Record<string, string> = {
  POOL_LOADED: "Pool loaded",
  AUCTION_STARTED: "Auction started",
  AUCTION_PAUSED: "Auction paused",
  AUCTION_RESUMED: "Auction resumed",
  AUCTION_COMPLETED: "Auction completed",
  PLAYER_SELECTED: "Selected",
  PLAYER_SOLD: "Sold",
  PLAYER_UNSOLD: "Unsold",
  SALE_REVERSED: "Sale undone",
  SALE_CORRECTED: "Sale corrected",
  PLAYER_REOPENED: "Reopened",
};

type LogEntry =
  | { kind: "event"; key: string; at: string; e: AuctionAdminDetail["events"][number] }
  | { kind: "bid"; key: string; at: string; b: AuctionAdminDetail["bids"][number] };

/** Every recorded event and bid, newest first (bids that were undone stay listed, struck through). */
function ActivityLog({ detail, players, teams }: { detail: AuctionAdminDetail | null; players: Map<string, AuctionPlayerView>; teams: Map<string, AuctionTeamView> }) {
  const entries = useMemo<LogEntry[]>(() => {
    if (!detail) return [];
    const all: LogEntry[] = [
      ...detail.events.map((e) => ({ kind: "event" as const, key: `e${e.id}`, at: e.at, e })),
      ...detail.bids.map((b) => ({ kind: "bid" as const, key: `b${b.bidId}`, at: b.at, b })),
    ];
    return all.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
  }, [detail]);
  const time = (at: string) => new Date(at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  return (
    <section aria-labelledby="log-heading" className="rounded-2xl border border-white/10 bg-[#0b1222]/80 p-4">
      <h2 id="log-heading" className="section-title">AUDIT LOG</h2>
      <ol className="mt-3 max-h-[420px] space-y-1 overflow-y-auto pr-1 text-sm">
        {!entries.length && <li className="text-white/40">No activity yet.</li>}
        {entries.map((entry) =>
          entry.kind === "event" ? (
            <li key={entry.key} className="flex gap-3 border-b border-white/5 py-1.5">
              <span className="w-16 shrink-0 tabular-nums text-white/40">{time(entry.at)}</span>
              <span className="min-w-0 flex-1">
                <b className={cn(entry.e.type === "PLAYER_SOLD" && "text-emerald-300", entry.e.type === "SALE_REVERSED" && "text-red-300", entry.e.type === "PLAYER_UNSOLD" && "text-amber-200")}>
                  {EVENT_TEXT[entry.e.type] ?? entry.e.type}
                </b>
                {entry.e.playerId && <span className="uppercase"> · {players.get(entry.e.playerId)?.name ?? entry.e.playerId}</span>}
                {entry.e.teamId && <span> · {teams.get(entry.e.teamId)?.name ?? entry.e.teamId}</span>}
                {entry.e.amount != null && <span className="tabular-nums"> · {inr(entry.e.amount)}</span>}
                {entry.e.metadata?.forced === true && <span className="text-amber-200"> · closed early</span>}
                {typeof entry.e.metadata?.reason === "string" && <span className="text-white/50"> · “{entry.e.metadata.reason}”</span>}
              </span>
              <span className="shrink-0 text-xs text-white/35">{entry.e.adminId}</span>
            </li>
          ) : (
            <li key={entry.key} className={cn("flex gap-3 border-b border-white/5 py-1.5", entry.b.retractedAt && "text-white/40")}>
              <span className="w-16 shrink-0 tabular-nums text-white/40">{time(entry.at)}</span>
              <span className="min-w-0 flex-1">
                <b className={cn("text-sky-200", entry.b.retractedAt && "line-through decoration-white/40")}>Bid {inr(entry.b.amount)}</b>
                {entry.b.method === "MANUAL" && <span className="ml-1.5 rounded bg-gold/15 px-1.5 py-px text-[10px] font-bold tracking-wider text-gold-light">MANUAL</span>}
                <span> · {teams.get(entry.b.teamId)?.name ?? entry.b.teamId}</span>
                <span className="uppercase"> · {players.get(entry.b.playerId)?.name ?? entry.b.playerId}</span>
                {entry.b.retractedAt && <span className="text-red-200/80"> · undone by {entry.b.retractedBy}</span>}
              </span>
              <span className="shrink-0 text-xs text-white/35">{entry.b.adminId}</span>
            </li>
          ),
        )}
      </ol>
    </section>
  );
}

function ConfirmDialog({ dialog, s, busy, onClose, onConfirm }: { dialog: Exclude<NonNullable<Dialog>, { kind: "correct" }>; s: AuctionSnapshot; busy: boolean; onClose: () => void; onConfirm: (extra?: string) => void }) {
  const [reason, setReason] = useState("");
  const submitting = useRef(false);
  const confirm = (extra?: string) => {
    if (submitting.current || busy) return; // one submission per dialog, even on a fast double-click
    submitting.current = true;
    onConfirm(extra);
    // Re-arm after the request settles (dialog stays open only on a failed correction).
    setTimeout(() => (submitting.current = false), 400);
  };

  if (dialog.kind === "sell") {
    const after = dialog.team.remaining - dialog.price;
    return (
      <Modal title="CONFIRM SALE" onClose={onClose} busy={busy}>
        <div className="flex items-center gap-4">
          <span className="relative size-20 shrink-0 overflow-hidden rounded-xl ring-1 ring-gold/50">
            <PlayerPhoto src={dialog.player.photo} name={dialog.player.name} sizes="80px" stage framing={dialog.player.framing} zoom={false} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xl font-black uppercase">{dialog.player.name}</p>
            <p className="text-xs font-bold tracking-[0.18em] text-gold-light">{roleText(dialog.player.role)}</p>
          </div>
        </div>
        <div className="mt-5 flex items-center gap-3 rounded-2xl bg-gold/10 p-4">
          <TeamLogo team={dialog.team} className="size-12 text-sm" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold tracking-[0.2em] text-white/60">SOLD TO</p>
            <p className="text-lg leading-tight font-black break-words">{dialog.team.name}</p>
          </div>
          <p className="text-2xl font-black tabular-nums text-gold-light sm:text-3xl">{inr(dialog.price)}</p>
        </div>
        <p className="mt-3 text-sm text-white/70">
          Highest bid. {dialog.team.name} will have <b>{inr(after)}</b> left and <b>{dialog.team.purchased + 1} / {s.rules.playersPerTeam}</b> auction players.
        </p>
        <DialogButtons busy={busy} confirmLabel="CONFIRM SOLD" onCancel={onClose} onConfirm={() => confirm()} />
      </Modal>
    );
  }
  if (dialog.kind === "unsold") {
    return (
      <Modal title="MARK UNSOLD" onClose={onClose} busy={busy}>
        <p className="text-base">
          Nobody bid. Mark <b className="uppercase">{dialog.player.name}</b> as UNSOLD? They stay in the pool and can be put up again in a later round.
        </p>
        <DialogButtons busy={busy} confirmLabel="MARK UNSOLD" onCancel={onClose} onConfirm={() => confirm()} />
      </Modal>
    );
  }
  if (dialog.kind === "reopen") {
    return (
      <Modal title="REOPEN UNSOLD PLAYER" onClose={onClose} busy={busy}>
        <p className="text-base">
          Return <b className="uppercase">{dialog.player.name}</b> to <b>AVAILABLE</b> so the auctioneer can put them up again? Their UNSOLD history stays in the audit log.
        </p>
        <label htmlFor="reopen-reason" className="mt-4 block text-[11px] font-bold tracking-[0.2em] text-white/50">
          REASON (REQUIRED)
        </label>
        <textarea
          id="reopen-reason"
          data-autofocus
          value={reason}
          maxLength={300}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          className="mt-2 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm outline-none focus:border-gold"
          placeholder="e.g. Second round for unsold players"
        />
        <DialogButtons busy={busy} disabled={!validReason(reason)} confirmLabel="REOPEN PLAYER" onCancel={onClose} onConfirm={() => confirm(reason)} />
      </Modal>
    );
  }
  if (dialog.action === "complete") {
    const ppt = s.rules.playersPerTeam;
    const short = s.teams.filter((t) => t.purchased !== ppt);
    const notSold = s.counts.pool - s.counts.sold;
    if (notSold > 0 || short.length > 0) {
      return (
        <Modal title="CLOSE AUCTION EARLY" onClose={onClose} busy={busy}>
          <p className="text-base">
            The auction is not finished: <b>{notSold}</b> player{notSold === 1 ? " is" : "s are"} not sold and <b>{short.length}</b> team{short.length === 1 ? " has" : "s have"} fewer than {ppt}{" "}
            auction players. Closing now is final: no more bids, sales or corrections.
          </p>
          {short.length > 0 && (
            <p className="mt-2 text-sm text-white/60">
              {short.map((t) => `${t.short} ${t.purchased}/${ppt}`).join(" · ")}
            </p>
          )}
          <label htmlFor="close-reason" className="mt-4 block text-[11px] font-bold tracking-[0.2em] text-white/50">
            REASON (REQUIRED, KEPT IN THE AUDIT LOG)
          </label>
          <textarea
            id="close-reason"
            data-autofocus
            value={reason}
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="mt-2 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm outline-none focus:border-gold"
            placeholder="e.g. Organisers agreed to finish with the remaining players unsold"
          />
          <DialogButtons busy={busy} danger disabled={!validReason(reason)} confirmLabel="CLOSE AUCTION EARLY" onCancel={onClose} onConfirm={() => confirm(reason)} />
        </Modal>
      );
    }
  }
  const copy: [string, string] = ({
    loadPool: [
      "LOAD VICTORY CUP POOL",
      `Load the Victory Cup pool? This copies the ${victoryCup.totalPlayers} players from the Victory Cup player sheet, sets up the ${victoryCup.totalTeams} teams and their icon players, and writes the auction rules. It replaces any pool loaded earlier and is locked once the auction starts.`,
    ],
    start: ["START AUCTION", "Start the auction? The player pool, icon players and rules are locked from this point."],
    pause: ["PAUSE AUCTION", "Pause the auction? Bids, sales and player changes are blocked until you resume."],
    resume: ["RESUME AUCTION", "Resume the auction?"],
    complete: ["COMPLETE AUCTION", "Complete the auction? Every player is sold and every squad is full. This is final: no more sales or corrections."],
  } satisfies Record<StatusAction, [string, string]>)[dialog.action];
  return (
    <Modal title={copy[0]} onClose={onClose} busy={busy}>
      <p className="text-base">{copy[1]}</p>
      <DialogButtons busy={busy} confirmLabel={copy[0]} onCancel={onClose} onConfirm={() => confirm()} />
    </Modal>
  );
}

function DialogButtons({ busy, disabled = false, danger = false, confirmLabel, onCancel, onConfirm }: { busy: boolean; disabled?: boolean; danger?: boolean; confirmLabel: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="mt-6 flex justify-end gap-3">
      <button type="button" onClick={onCancel} disabled={busy} className="btn-ghost h-12">
        Cancel
      </button>
      <button type="button" data-autofocus onClick={onConfirm} disabled={busy || disabled} className={cn("h-12", danger ? "btn-danger" : "btn-gold")}>
        {busy ? "SAVING…" : confirmLabel}
      </button>
    </div>
  );
}
