/**
 * Victory Cup – Season 2 stadium: roof-mounted floodlight bank, terraced bowl, trophy silhouette,
 * dark amber outfield with the pitch in perspective (public/victory-cup/stadium.svg, one cached file).
 * Lighting layers on top keep the portrait lit and the player's name readable on every screen shape.
 */
export function VictoryBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#050405]" aria-hidden="true">
      <div className="absolute inset-0 bg-[url(/victory-cup/stadium.svg)] bg-cover bg-[center_top]" />

      {/* warm key light on the portrait: centred on phones, left on wide screens */}
      <div className="absolute inset-0 bg-[radial-gradient(45%_40%_at_50%_38%,rgb(255_196_102/0.16),transparent_70%)] wide:bg-[radial-gradient(28%_46%_at_25%_52%,rgb(255_196_102/0.20),transparent_72%)]" />
      {/* shade behind the name and role so they stay the strongest element */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_45%,rgb(5_4_5/0.72)_80%)] wide:bg-[linear-gradient(90deg,transparent_40%,rgb(5_4_5/0.6)_62%,rgb(5_4_5/0.75)_100%)]" />
      {/* amber floor glow and vignette */}
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[radial-gradient(60%_100%_at_50%_100%,rgb(214_150_47/0.18),transparent_70%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(130%_100%_at_50%_42%,transparent_52%,rgb(0_0_0/0.8)_100%)]" />
    </div>
  );
}
