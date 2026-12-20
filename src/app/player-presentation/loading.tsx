import { VictoryBackdrop } from "@/components/victory-cup/VictoryBackdrop";
import { VictoryCrest } from "@/components/victory-cup/VictoryCrest";

export default function Loading() {
  return (
    <div data-presentation className="fixed inset-0 z-50 grid place-items-center text-white" role="status">
      <VictoryBackdrop />
      <div className="relative flex flex-col items-center gap-5">
        <VictoryCrest className="h-16 w-[3.7rem] animate-pulse drop-shadow-[0_0_20px_rgb(212_167_44/0.5)]" />
        <p className="text-xs font-bold tracking-[0.42em] text-gold-light">LOADING PLAYERS</p>
      </div>
    </div>
  );
}
