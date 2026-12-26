import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { auctionEnv, fetchSnapshot } from "@/auction/server";
import { site } from "@/config/site";
import { teams } from "@/config/tournament";
import { TeamDashboard } from "@/components/teams/TeamDashboard";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const team = teams.find((t) => t.slug === slug);
  if (!team) return { title: "Team" };
  return {
    title: `${team.name} – Squad`,
    description: `${team.name}: owner ${team.owner}${team.coOwner ? `, co-owner ${team.coOwner}` : ""}, icon player ${team.icon}. Live squad and purse in the ${site.name} ${site.season} auction.`,
  };
}

/** Public team dashboard: squad, purse and slots, updated live during the auction. */
export default async function TeamPage({ params }: Props) {
  await connection();
  const { slug } = await params;
  const team = teams.find((t) => t.slug === slug);
  if (!team) notFound();
  const env = auctionEnv();
  const snapshot = env ? await fetchSnapshot(env).catch(() => null) : null;
  return <TeamDashboard team={team} initial={snapshot} live={!!env} />;
}
