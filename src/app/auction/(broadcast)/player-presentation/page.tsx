import type { Metadata } from "next";
import { PlayerScreen } from "@/components/broadcast/PlayerScreen";

export const metadata: Metadata = {
  title: "Player Presentation",
  description: "Live player auction display for Victory Cup – Season 2: current player, highest bid, team purses and results.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <PlayerScreen />;
}
