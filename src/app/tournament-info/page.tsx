import type { Metadata } from "next";
import { connection } from "next/server";
import { Megaphone } from "lucide-react";
import { site } from "@/config/site";
import { teamCount, tournament } from "@/config/tournament";
import { victoryCup } from "@/config/victory-cup";
import { InfoHero } from "@/components/tournament/InfoHero";
import { KeyDates } from "@/components/tournament/KeyDates";
import { PrizeSection } from "@/components/tournament/PrizeSection";
import { AuctionCard, FeesCard, VenueCard } from "@/components/tournament/DetailCards";
import { ContactSection } from "@/components/tournament/ContactSection";

export const metadata: Metadata = {
  title: "Tournament Information",
  description: `${site.name} ${site.season}: ${teamCount} teams, ${victoryCup.totalPlayers} auction players and ${victoryCup.iconPlayers} icon players. Auction format, squads and official announcements.`,
};

export default async function TournamentInfoPage() {
  await connection(); // deadline and countdown status are evaluated per request
  const now = new Date();
  const pending = [
    !tournament.matchStart && "match dates",
    !tournament.venue && "venue",
    !tournament.auction.date && "auction date",
    !tournament.prizes && "prize money",
    !tournament.contacts.length && "organiser contacts",
  ].filter((x): x is string => !!x);

  return (
    <>
      <InfoHero now={now} />
      <div className="container-page space-y-12 pt-8 sm:space-y-16 sm:pt-12">
        <KeyDates now={now} />
        <PrizeSection />
        <div className="grid gap-3 sm:gap-4 md:grid-cols-2 lg:grid-cols-3">
          <AuctionCard />
          <FeesCard now={now} />
          <VenueCard />
          {pending.length > 0 && (
            <section aria-labelledby="pending-title" className="flex h-full flex-col rounded-[20px] border border-dashed border-line bg-mist/60 p-5 sm:p-6">
              <div className="flex items-center gap-3">
                <span className="inline-flex size-10 items-center justify-center rounded-xl bg-navy text-gold">
                  <Megaphone className="size-[18px]" strokeWidth={2} aria-hidden="true" />
                </span>
                <h2 id="pending-title" className="text-lg font-black tracking-tight">
                  Coming soon
                </h2>
              </div>
              <p className="mt-4 text-[15px] leading-relaxed text-muted">
                The organisers have not announced the {pending.join(", ").replace(/, ([^,]*)$/, " and $1")} yet. They will appear here as soon as they are
                official.
              </p>
            </section>
          )}
        </div>
        <ContactSection />
      </div>
    </>
  );
}
