"use client";

import { ArrowLeft, Crown, Gavel, Radio } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { formatInr, teamPosition } from "@/auction/rules";
import type { AuctionSnapshot, AuctionTeamView } from "@/auction/types";
import { TOURNAMENT_ID, victoryCup, victoryCupRules } from "@/config/victory-cup";
import { useAuctionLive } from "@/components/auction/useAuctionLive";
import { PlayerPhoto } from "@/components/players/PlayerPhoto";
import { RoleBadge } from "@/components/players/RoleBadge";
import { TeamCrest } from "@/components/teams/TeamCrest";
import { cn } from "@/lib/utils";
import type { Team } from "@/types/tournament";

const STATUS_TEXT: Record<AuctionSnapshot["status"], string> = {
  NOT_STARTED: "Auction not started",
  ACTIVE: "Auction live",
  PAUSED: "Auction paused",
  COMPLETED: "Auction completed",
};

/** The team's live position. Before the Victory Cup pool is loaded every team starts with a full purse. */
function useTeamView(team: Team, snapshot: AuctionSnapshot | null) {
  return useMemo(() => {
    const loaded = snapshot?.tournament === TOURNAMENT_ID;
    const rules = loaded && snapshot ? snapshot.rules : { ...victoryCupRules };
    const live: AuctionTeamView | undefined = loaded ? snapshot?.teams.find((t) => t.id === team.slug) : undefined;
    const pos = teamPosition(rules, live ?? { initialBudget: rules.teamBudget, spent: 0, purchased: 0 });
    return {
      loaded,
      rules,
      initialBudget: live?.initialBudget ?? rules.teamBudget,
      pos,
      icon: live?.icon?.name ?? team.icon,
      players: live?.players ?? [],
    };
  }, [snapshot, team]);
}

export function TeamDashboard({ team, initial, live }: { team: Team; initial: AuctionSnapshot | null; live: boolean }) {
  const { snapshot, connection } = useAuctionLive(initial);
  const view = useTeamView(team, snapshot);
  const ppt = view.rules.playersPerTeam;
  const squad = view.pos.purchased + 1;
  const leading = view.loaded && snapshot?.bidding.open && snapshot.bidding.highest?.teamId === team.slug ? snapshot.bidding.highest : null;
  const leadingPlayer = leading ? snapshot?.players.find((p) => p.id === snapshot.bidding.playerId) : undefined;
  const spentPct = Math.min(100, (view.pos.spent / view.initialBudget) * 100);

  const stats: { label: string; value: string; strong?: boolean }[] = [
    { label: "Starting purse", value: formatInr(view.initialBudget) },
    { label: "Spent", value: formatInr(view.pos.spent) },
    { label: "Remaining", value: formatInr(view.pos.remaining), strong: true },
    { label: "Max next bid", value: view.pos.slotsLeft ? formatInr(view.pos.maxNextPrice) : "—" },
    { label: "Auction purchases", value: `${view.pos.purchased} / ${ppt}` },
    { label: "Squad members", value: `${squad} / ${ppt + 1}` },
  ];

  return (
    <>
      <header className="relative overflow-hidden bg-navy text-white">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(50%_70%_at_10%_-20%,rgb(96_165_250/0.28),transparent_65%),radial-gradient(45%_60%_at_95%_-20%,rgb(245_217_138/0.2),transparent_60%)]"
        />
        <div className="container-page relative pt-6 pb-8 sm:pt-8 sm:pb-12">
          <Link href="/teams" className="inline-flex min-h-11 items-center gap-1.5 text-[12px] font-bold tracking-[0.12em] text-white/70 hover:text-white">
            <ArrowLeft className="size-4" aria-hidden="true" /> ALL TEAMS
          </Link>
          <div className="mt-3 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-7">
            <TeamCrest team={team} className="w-24 sm:w-32" />
            <div className="min-w-0">
              <p className="text-[11px] font-bold tracking-[0.18em] text-gold-light">
                TEAM {String(team.number).padStart(2, "0")} · {victoryCup.name} · {victoryCup.season}
              </p>
              <h1 className="mt-1.5 text-[32px] leading-[0.98] font-black tracking-[-0.02em] break-words uppercase sm:text-5xl">{team.name}</h1>
              <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/75">
                <span>
                  Owner <b className="text-white">{team.owner}</b>
                </span>
                {team.coOwner && (
                  <span>
                    Co-owner <b className="text-white">{team.coOwner}</b>
                  </span>
                )}
              </p>
            </div>
            <p
              role="status"
              className={cn(
                "inline-flex items-center gap-2 self-start rounded-full border px-3 py-1 text-[11px] font-extrabold tracking-[0.16em] sm:ml-auto sm:self-center",
                snapshot?.status === "ACTIVE" ? "border-emerald-300/50 bg-emerald-400/10 text-emerald-200" : "border-white/20 bg-white/5 text-white/70",
              )}
            >
              {snapshot?.status === "ACTIVE" && <span className="size-2 animate-pulse rounded-full bg-emerald-400" aria-hidden="true" />}
              {(snapshot ? STATUS_TEXT[snapshot.status] : "Auction not started").toUpperCase()}
              {live && connection !== "live" && <span className="font-semibold tracking-normal text-amber-200">· reconnecting</span>}
            </p>
          </div>
        </div>
      </header>

      <div className="container-page space-y-8 pt-6 sm:space-y-10 sm:pt-8">
        {leading && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-gold/50 bg-gold-light/25 px-4 py-3 text-sm font-semibold text-ink" role="status">
            <Radio className="size-4 text-gold-deep" aria-hidden="true" />
            Leading the bidding: <b className="tabular-nums">{formatInr(leading.amount)}</b> for <b className="uppercase">{leadingPlayer?.name ?? "the player on screen"}</b>
          </p>
        )}

        <section aria-labelledby="purse-heading">
          <h2 id="purse-heading" className="sr-only">
            Purse and squad
          </h2>
          <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6">
            {stats.map((st) => (
              <div key={st.label} className={cn("rounded-2xl border px-4 py-3 shadow-card", st.strong ? "border-gold/50 bg-navy text-white" : "border-line bg-white")}>
                <dt className={cn("text-[10px] font-bold tracking-[0.12em] uppercase", st.strong ? "text-gold-light" : "text-muted")}>{st.label}</dt>
                <dd className={cn("mt-1 text-xl font-black tabular-nums sm:text-2xl", st.strong ? "text-gold-light" : "text-ink")}>{st.value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-line" role="meter" aria-label="Purse spent" aria-valuemin={0} aria-valuemax={view.initialBudget} aria-valuenow={view.pos.spent}>
            <div className="h-full rounded-full bg-gold transition-[width] duration-700" style={{ width: `${spentPct}%` }} />
          </div>
          <p className="mt-2 text-xs text-muted">
            {view.pos.slotsLeft} auction slot{view.pos.slotsLeft === 1 ? "" : "s"} left. The icon player is pre-assigned and does not use the purse.
          </p>
        </section>

        <section aria-labelledby="squad-heading">
          <h2 id="squad-heading" className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            SQUAD <span className="text-gold-deep tabular-nums">{squad}</span>
            <span className="text-muted tabular-nums">/{ppt + 1}</span>
          </h2>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <li className="relative flex flex-col overflow-hidden rounded-2xl bg-navy p-2 text-white ring-2 ring-gold">
              <div className="relative grid aspect-[4/5] place-items-center rounded-[14px] bg-[radial-gradient(circle_at_50%_35%,#12296b,#0a1a44_70%)]">
                <Crown className="size-12 text-gold" aria-hidden="true" />
              </div>
              <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-[10px] font-black tracking-[0.14em] text-ink">
                <Crown className="size-3" aria-hidden="true" /> ICON
              </span>
              <p className="mt-2 truncate px-1 text-sm font-extrabold uppercase">{view.icon}</p>
              <p className="px-1 pb-1 text-[11px] text-white/60">Pre-assigned</p>
            </li>
            {view.players.map((p, i) => (
              <li key={p.playerId} className="flex flex-col overflow-hidden rounded-2xl border border-line bg-white p-2 shadow-card">
                <div className="relative aspect-[4/5] overflow-hidden rounded-[14px] bg-mist">
                  <PlayerPhoto src={p.photo} name={p.name} sizes="(min-width: 1024px) 18vw, 45vw" framing={p.framing} />
                  <span className="absolute top-2 left-2 rounded-full bg-navy/85 px-2 py-0.5 text-[10px] font-black text-white tabular-nums">#{i + 1}</span>
                </div>
                <p className="mt-2 truncate px-1 text-sm font-extrabold uppercase">{p.name}</p>
                <div className="flex items-center justify-between gap-2 px-1 pb-1">
                  <RoleBadge role={p.role} />
                  <span className="text-sm font-black text-gold-deep tabular-nums">{formatInr(p.price)}</span>
                </div>
              </li>
            ))}
          </ul>
          {view.pos.slotsLeft > 0 && (
            <>
              <h3 className="mt-6 flex items-center gap-2 text-[11px] font-bold tracking-[0.16em] text-muted">
                <Gavel className="size-3.5" aria-hidden="true" /> {view.pos.slotsLeft} OPEN AUCTION SLOT{view.pos.slotsLeft === 1 ? "" : "S"}
              </h3>
              <ol className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-7 lg:grid-cols-13">
                {Array.from({ length: view.pos.slotsLeft }, (_, i) => (
                  <li key={i} className="rounded-xl border border-dashed border-line bg-mist/60 py-2 text-center text-[11px] font-bold text-muted tabular-nums">
                    {view.pos.purchased + i + 1}
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
      </div>
    </>
  );
}
