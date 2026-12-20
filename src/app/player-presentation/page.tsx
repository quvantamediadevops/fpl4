import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { PlayerPresentation } from "@/components/presentation/PlayerPresentation";
import { VictoryBackdrop } from "@/components/victory-cup/VictoryBackdrop";
import type { PresentationBrand, PresentationRole } from "@/components/presentation/types";
import { VictoryCrest } from "@/components/victory-cup/VictoryCrest";
import { victoryCup } from "@/config/victory-cup";
import { getVictoryCupDirectory, toPresentationPlayer } from "@/lib/victory-cup";

const TITLE = `Player Introduction · ${victoryCup.title}`;
const DESCRIPTION = `Full-screen player introductions for ${victoryCup.title}, ${victoryCup.location.toLowerCase().replace(/^./, (c) => c.toUpperCase())}.`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  robots: { index: false, follow: false },
  icons: { icon: "/victory-cup/crest.svg" },
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: victoryCup.title, images: [] },
  twitter: { card: "summary", title: TITLE, description: DESCRIPTION, images: [] },
};

const BRAND: PresentationBrand = { title: [victoryCup.name], season: victoryCup.season, eyebrow: victoryCup.location };
const ROLES: readonly PresentationRole[] = [
  { label: "BATSMAN", filter: "Batsmen" },
  { label: "BOWLER", filter: "Bowlers" },
  { label: "ALL-ROUNDER", filter: "All-Rounders" },
  { label: "WICKET-KEEPER", filter: "Wicket-Keepers" },
];

export default async function VictoryCupPresentationPage({ searchParams }: PageProps<"/player-presentation">) {
  const host = (await headers()).get("host");
  const [directory, params] = await Promise.all([getVictoryCupDirectory(host), searchParams]);

  if (!directory.ok) {
    return (
      <PresentationMessage
        title={directory.reason === "not_configured" ? "Player list is being set up" : "Players are temporarily unavailable"}
        description={
          directory.reason === "not_configured"
            ? "Players will appear here as soon as the Victory Cup player sheet is connected."
            : "We couldn't load the player list right now. Please try again in a moment."
        }
        retry={directory.reason === "unavailable"}
      />
    );
  }

  const players = directory.data.players.map(toPresentationPlayer);
  if (players.length === 0) {
    return <PresentationMessage title="No players yet" description="Players will appear here once they are added to the Victory Cup player sheet." />;
  }

  const requested = Number(Array.isArray(params.p) ? params.p[0] : params.p);
  const initialIndex = Number.isInteger(requested) && requested >= 1 && requested <= players.length ? requested - 1 : 0;

  return (
    <>
      <PlayerPresentation players={players} initialIndex={initialIndex} brand={BRAND} roles={ROLES} fullscreenKey />
      {directory.test && (
        <p className="pointer-events-none fixed top-[4.75rem] left-1/2 z-[70] -translate-x-1/2 rounded-full whitespace-nowrap border border-amber-300/50 bg-black/70 px-3 py-1 text-[10px] font-bold tracking-[0.2em] text-amber-200">
          LOCAL TEST DATA · NOT REAL PLAYERS
        </p>
      )}
    </>
  );
}

function PresentationMessage({ title, description, retry = false }: { title: string; description: string; retry?: boolean }) {
  return (
    <div data-presentation className="fixed inset-0 z-50 grid place-items-center px-6 text-center text-white">
      <VictoryBackdrop />
      <div className="relative flex max-w-xl flex-col items-center">
        <VictoryCrest className="h-20 w-[4.6rem] drop-shadow-[0_0_24px_rgb(212_167_44/0.55)]" />
        <p className="mt-6 text-xs font-bold tracking-[0.42em] text-gold-light">
          {victoryCup.name} · {victoryCup.season}
        </p>
        <p className="mt-2 text-[10px] font-bold tracking-[0.42em] text-white/45">PLAYER INTRODUCTION</p>
        <h1 className="mt-4 text-3xl font-black tracking-tight sm:text-5xl">{title}</h1>
        <p className="mt-4 text-base text-white/65 sm:text-lg">{description}</p>
        {retry && (
          <Link
            href="/player-presentation"
            prefetch={false}
            className="mt-8 inline-flex h-12 items-center rounded-full border border-gold/60 px-6 text-sm font-bold tracking-[0.2em] text-gold-light transition hover:bg-gold/10"
          >
            TRY AGAIN
          </Link>
        )}
      </div>
    </div>
  );
}
