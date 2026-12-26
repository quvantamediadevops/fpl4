import { Crown, Shield, Users, UsersRound } from "lucide-react";
import { StatCard } from "@/components/ui/StatCard";

/** Tournament format at a glance; the auction-player count comes from the sheet when it loaded. */
export function TournamentStats({ teamCount, auctionPlayers, squadSize }: { teamCount: number; auctionPlayers: number | null; squadSize: number }) {
  return (
    <section aria-label="Tournament statistics" className="container-page relative -mt-8 sm:-mt-10">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-4">
        <StatCard icon={Shield} value={teamCount} label="Teams" />
        {auctionPlayers !== null && <StatCard icon={Users} value={auctionPlayers} label="Auction Players" accent="bat" />}
        <StatCard icon={Crown} value={teamCount} label="Icon Players" />
        <StatCard icon={UsersRound} value={squadSize} label="Players per Squad" accent="bat" />
      </div>
    </section>
  );
}
