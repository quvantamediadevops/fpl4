import type { Metadata } from "next";
import { headers } from "next/headers";
import { site } from "@/config/site";
import { getVictoryCupDirectory, playerStats, toPublicPlayer } from "@/lib/victory-cup";
import { DataUnavailable } from "@/components/ui/DataUnavailable";
import { PlayerDirectory } from "@/components/players/PlayerDirectory";
import { PlayerStatsBar } from "@/components/players/PlayerStatsBar";
import { PlayersHeader } from "@/components/players/PlayersHeader";

export const metadata: Metadata = {
  title: "Players",
  description: `The auction players of ${site.name} – ${site.season}. Search by name and filter batsmen, bowlers, all-rounders and wicket-keepers.`,
  openGraph: { url: "/players", title: `Players | ${site.name} – ${site.season}` },
};

export default async function PlayersPage() {
  const directory = await getVictoryCupDirectory((await headers()).get("host"));

  return (
    <>
      <PlayersHeader>{directory.ok && <PlayerStatsBar stats={playerStats(directory.data)} />}</PlayersHeader>
      <section aria-label="Player directory" className="container-page pt-2 sm:pt-3">
        {directory.ok ? (
          <PlayerDirectory
            players={directory.data.players.map(toPublicPlayer)}
            stats={playerStats(directory.data)}
            pageSize={site.playersPerPage}
          />
        ) : (
          <DataUnavailable reason={directory.reason} />
        )}
      </section>
    </>
  );
}
