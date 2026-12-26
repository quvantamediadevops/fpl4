import Link from "next/link";
import { ArrowRight, Radio } from "lucide-react";
import type { PublicPlayer } from "@/types/player";
import { site } from "@/config/site";
import { victoryCup } from "@/config/victory-cup";
import { formatNumber } from "@/lib/utils";
import { ButtonLink } from "@/components/ui/Button";
import { FadeIn } from "@/components/ui/FadeIn";
import { Emblem } from "@/components/layout/Logo";
import { PlayerPhoto } from "@/components/players/PlayerPhoto";
import { RoleBadge } from "@/components/players/RoleBadge";

function SeamRings() {
  return (
    <svg viewBox="0 0 600 600" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
      <circle cx="300" cy="300" r="290" fill="none" stroke="#ffffff" strokeOpacity="0.08" />
      <circle cx="300" cy="300" r="220" fill="none" stroke="#F5D98A" strokeOpacity="0.35" />
      <path d="M120 120c80 70 80 290 0 360M480 120c-80 70-80 290 0 360" fill="none" stroke="#D4A72C" strokeOpacity="0.4" strokeDasharray="2 9" strokeLinecap="round" strokeWidth="3" />
    </svg>
  );
}

function PhotoCollage({ players }: { players: PublicPlayer[] }) {
  const placement = [
    "left-[6%] top-[14%] w-[44%] -rotate-6",
    "right-[6%] top-[6%] w-[46%] rotate-[5deg]",
    "left-1/2 bottom-[4%] w-[48%] -translate-x-1/2 rotate-[-1deg]",
  ];
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[520px]">
      <SeamRings />
      {players.length === 0 ? (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex size-40 items-center justify-center rounded-full bg-navy-2/60 ring-1 ring-gold/40 shadow-lift">
            <Emblem className="h-24 w-20" />
          </div>
        </div>
      ) : (
        players.slice(0, 3).map((player, i) => (
          <Link
            key={player.id}
            href={`/players/${player.id}`}
            className={`absolute rounded-[20px] bg-white p-1.5 text-ink shadow-[0_24px_50px_-20px_rgb(0_0_0/0.7)] ring-1 ring-gold/40 transition-transform duration-300 hover:z-10 hover:scale-[1.03] ${placement[i]}`}
          >
            <div className="relative aspect-[4/5] overflow-hidden rounded-[15px] bg-mist">
              <PlayerPhoto src={player.photo} name={player.name} sizes="240px" priority={i === 0} framing={player.framing} />
            </div>
            <div className="flex items-center justify-between gap-2 px-1.5 pt-2 pb-1">
              <span className="truncate text-xs font-semibold">{player.name}</span>
              <span className="text-[10px] font-bold text-muted tabular-nums">{formatNumber(player.number)}</span>
            </div>
            <div className="px-1.5 pb-1">
              <RoleBadge role={player.role} />
            </div>
          </Link>
        ))
      )}
    </div>
  );
}

function AvatarStrip({ players, total }: { players: PublicPlayer[]; total: number }) {
  const shown = players.filter((p) => p.photo).slice(0, 5);
  if (total === 0) return null;
  return (
    <Link href="/players" className="mt-7 flex min-h-11 items-center gap-3 lg:hidden">
      {shown.length > 0 && (
        <span className="flex -space-x-2.5">
          {shown.map((p) => (
            <span key={p.id} className="relative size-9 overflow-hidden rounded-full bg-navy-2 ring-2 ring-navy">
              <PlayerPhoto src={p.photo} name={p.name} sizes="48px" framing={p.framing} zoom={false} />
            </span>
          ))}
        </span>
      )}
      <span className="text-sm text-white/70">
        <span className="font-bold text-white tabular-nums">{total}</span> auction players
      </span>
      <ArrowRight className="size-4 text-gold" />
    </Link>
  );
}

export function HeroSection({ players, total }: { players: PublicPlayer[]; total: number }) {
  const featured = players.filter((p) => p.photo);
  return (
    <section className="relative overflow-hidden bg-navy text-white">
      {/* Stadium lighting: two floodlight pools over deep navy. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(55%_60%_at_12%_-10%,rgb(96_165_250/0.30),transparent_65%),radial-gradient(50%_55%_at_92%_-12%,rgb(245_217_138/0.22),transparent_62%),linear-gradient(180deg,#0a1a44_0%,#07122f_100%)]"
      />
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-gold/60 to-transparent" />
      <div className="container-page relative grid items-center gap-10 pt-10 pb-16 sm:pt-16 sm:pb-20 lg:grid-cols-[1.1fr_1fr] lg:pt-20 lg:pb-24">
        <div>
          <FadeIn>
            <p className="inline-flex items-center gap-2 rounded-full border border-gold/40 bg-white/5 px-3 py-1 text-[11px] font-bold tracking-[0.14em] text-gold-light">
              <span className="size-1.5 rounded-full bg-gold" aria-hidden="true" />
              {site.seasonUpper} · OFFICIAL WEBSITE
            </p>
          </FadeIn>
          <FadeIn delay={0.05}>
            <h1 className="mt-5 text-[52px] leading-[0.92] font-black tracking-[-0.03em] xs:text-[60px] sm:text-7xl lg:text-8xl">
              VICTORY
              <br />
              <span className="bg-[linear-gradient(180deg,#fff3c4_0%,#f5d98a_35%,#d4a72c_70%,#a87916_100%)] bg-clip-text text-transparent">CUP</span>
            </h1>
            <p className="mt-3 text-sm font-extrabold tracking-[0.32em] text-royal-light sm:text-base">{site.subtitleUpper}</p>
          </FadeIn>
          <FadeIn delay={0.1}>
            <p className="mt-5 max-w-md text-[15px] leading-relaxed text-white/70 sm:text-base">
              {victoryCup.totalTeams} teams, {victoryCup.totalPlayers} auction players and {victoryCup.iconPlayers} icon players. Discover the players, meet the
              teams and follow the live auction.
            </p>
          </FadeIn>
          <FadeIn delay={0.15}>
            <div className="mt-7 grid gap-2.5 xs:flex xs:flex-wrap">
              <ButtonLink href="/players" variant="gold">
                EXPLORE PLAYERS
                <ArrowRight className="size-4" />
              </ButtonLink>
              <ButtonLink href="/teams" variant="secondary">
                MEET THE TEAMS
              </ButtonLink>
              <ButtonLink href="/auction/player-presentation" variant="secondary" className="bg-white/5 text-white ring-white/20 hover:bg-white/10 hover:ring-white/40">
                <Radio className="size-4 text-gold" aria-hidden="true" />
                LIVE AUCTION
              </ButtonLink>
            </div>
            <AvatarStrip players={players} total={total} />
          </FadeIn>
        </div>
        <FadeIn delay={0.12} y={20} className="hidden lg:block">
          <PhotoCollage players={featured} />
        </FadeIn>
      </div>
    </section>
  );
}
