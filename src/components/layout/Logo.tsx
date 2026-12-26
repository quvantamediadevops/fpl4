import Link from "next/link";
import { site } from "@/config/site";
import { VictoryCrest } from "@/components/victory-cup/VictoryCrest";
import { cn } from "@/lib/utils";

/** The site's emblem: the Victory Cup crest. */
export function Emblem({ className }: { className?: string }) {
  return <VictoryCrest className={className} />;
}

export function SeasonBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border border-gold/40 bg-gold-light/25 px-2 py-0.5 text-[10px] font-bold tracking-[0.12em] text-gold-deep",
        className,
      )}
    >
      {site.seasonUpper}
    </span>
  );
}

export function Logo() {
  return (
    <Link href="/" className="flex min-h-11 items-center gap-2.5" aria-label={`${site.name} – ${site.season} home`}>
      <Emblem className="h-9 w-8 sm:h-10 sm:w-9" />
      <span className="flex flex-col leading-none">
        <span className="text-[13px] font-black tracking-[0.12em] text-ink sm:text-[15px]">{site.nameUpper}</span>
        <span className="mt-1 flex items-center gap-1.5">
          <span className="text-[9px] font-extrabold tracking-[0.14em] text-royal sm:text-[10px]">{site.subtitleUpper}</span>
          <SeasonBadge className="hidden xs:inline-flex" />
        </span>
      </span>
    </Link>
  );
}
