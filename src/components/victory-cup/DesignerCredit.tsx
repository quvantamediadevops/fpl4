import { InstagramGlyph } from "@/components/icons/InstagramGlyph";
import { cn } from "@/lib/utils";

const HANDLE = "ideeptiranjan";

/**
 * Designer credit shared by the player introduction and the live auction presenter: one quiet gold line
 * under the screen's content, kept in fullscreen. Spacing comes from the screen (className).
 */
export function DesignerCredit({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "relative z-10 flex shrink-0 items-center justify-center gap-[0.7em] px-4 text-[clamp(0.66rem,0.74vw,0.86rem)] leading-none whitespace-nowrap",
        className,
      )}
    >
      {/* edgeless shade so lines in the stadium artwork never run through the credit */}
      <span
        className="pointer-events-none absolute inset-x-0 -top-[0.7em] bottom-0 mx-auto w-[min(32rem,100%)] bg-[radial-gradient(50%_50%_at_50%_45%,rgb(6_5_4/0.92),rgb(6_5_4/0.72)_55%,transparent)]"
        aria-hidden="true"
      />
      <span className="relative font-semibold tracking-[0.22em] text-[#e9dcc0]/60 sm:tracking-[0.28em]">AUCTION DESIGNED BY</span>
      {/* small text, but the invisible ::after extends the tap area to a comfortable touch target */}
      <a
        href={`https://instagram.com/${HANDLE}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`@${HANDLE} on Instagram (opens in a new tab)`}
        className="group relative inline-flex items-center gap-[0.45em] rounded-sm font-bold tracking-[0.06em] text-gold-light transition-colors duration-300 after:absolute after:-inset-x-2 after:-inset-y-2.5 after:content-[''] hover:text-[#fff3cf] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
      >
        <InstagramGlyph className="size-[1.2em] shrink-0 text-gold transition-colors group-hover:text-gold-light" />
        <span className="[text-shadow:0_0_12px_rgb(212_167_44/0.55)]">@{HANDLE}</span>
      </a>
    </p>
  );
}
