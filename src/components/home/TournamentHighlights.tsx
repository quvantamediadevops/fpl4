import { ArrowRight, Coins, Crown, Gavel, TrendingUp, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { victoryCupRules } from "@/config/victory-cup";
import { formatINR } from "@/lib/tournament";
import { Eyebrow } from "@/components/ui/PageHeader";

function Tile({ icon: Icon, label, value, sub, dark }: { icon: LucideIcon; label: string; value: string; sub?: string; dark?: boolean }) {
  return (
    <div className={dark ? "rounded-2xl bg-navy p-4 text-white ring-1 ring-gold/40 sm:p-5" : "rounded-2xl border border-line bg-white p-4 shadow-card sm:p-5"}>
      <p className={`flex items-center gap-1.5 text-[10px] font-bold tracking-[0.12em] uppercase ${dark ? "text-white/60" : "text-muted"}`}>
        <Icon className={`size-3.5 ${dark ? "text-gold" : "text-gold-deep"}`} strokeWidth={2.25} aria-hidden="true" />
        {label}
      </p>
      <p className={`mt-2 text-xl leading-tight font-black tracking-tight tabular-nums sm:text-2xl ${dark ? "text-gold" : "text-ink"}`}>{value}</p>
      {sub && <p className={`mt-0.5 text-xs ${dark ? "text-white/60" : "text-muted"}`}>{sub}</p>}
    </div>
  );
}

/** The auction format: every number comes from the auction rules in the tournament config. */
export function TournamentHighlights() {
  const r = victoryCupRules;
  return (
    <section className="container-page mt-12 sm:mt-16" aria-labelledby="highlights-heading">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow>Player auction</Eyebrow>
          <h2 id="highlights-heading" className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
            HOW THE AUCTION WORKS
          </h2>
        </div>
        <Link
          href="/tournament-info"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-5 text-[11px] font-bold tracking-[0.08em] ring-1 ring-line transition hover:bg-mist active:scale-[0.97]"
        >
          TOURNAMENT INFO
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <Tile icon={Coins} label="Purse per team" value={formatINR(r.teamBudget)} sub="Icon players cost nothing" dark />
        <Tile icon={Gavel} label="Base price" value={formatINR(r.minimumBid)} sub="Every auction player" />
        <Tile icon={TrendingUp} label="Bid steps" value={`+${formatINR(r.bidIncrementSmall)} · +${formatINR(r.bidIncrementLarge)}`} sub={`+${formatINR(r.bidIncrementSmall)} up to ${formatINR(r.bidIncrementThreshold)}, then +${formatINR(r.bidIncrementLarge)}`} />
        <Tile icon={Crown} label="Squad" value={`1 + ${r.playersPerTeam}`} sub={`Icon player + ${r.playersPerTeam} auction buys`} />
      </div>
    </section>
  );
}
