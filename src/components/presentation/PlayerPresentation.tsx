"use client";

import { AnimatePresence, m, useReducedMotion, type Variants } from "motion/react";
import { ChevronLeft, ChevronRight, List, Maximize, Minimize, Search } from "lucide-react";
import { InstagramGlyph } from "@/components/icons/InstagramGlyph";
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { PlayerPhoto } from "@/components/players/PlayerPhoto";
import { cn } from "@/lib/utils";
import { PresentationPlayerList } from "./PresentationPlayerList";
import { PresentationSearch } from "./PresentationSearch";
import { VictoryBackdrop } from "@/components/victory-cup/VictoryBackdrop";
import { VictoryCrest } from "@/components/victory-cup/VictoryCrest";
import { padPosition } from "./shared";
import type { PresentationBrand, PresentationPlayer, PresentationRole } from "./types";
import { useFitText } from "./useFitText";

/** The photo frame is ~40% of the viewport width side by side, ~70% when stacked. */
const PHOTO_SIZES = "(min-width: 1024px) 42vw, 70vw";
const PHOTO_WIDTHS = [240, 480, 960];
const IDLE_MS = 2500;
const EASE = [0.22, 1, 0.36, 1] as const;

const photoVariants: Variants = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 28, scale: 1.06 }),
  center: { opacity: 1, x: 0, scale: 1, transition: { duration: 0.75, ease: EASE } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -28, scale: 0.98, transition: { duration: 0.45, ease: EASE } }),
};

const identityVariants: Variants = {
  enter: {},
  center: { transition: { staggerChildren: 0.1, delayChildren: 0.12 } },
  exit: { opacity: 0, transition: { duration: 0.22 } },
};

const riseVariants: Variants = {
  enter: { opacity: 0, y: 14 },
  center: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } },
};

const underlineVariants: Variants = {
  enter: { opacity: 0, scaleX: 0 },
  center: { opacity: 1, scaleX: 1, transition: { duration: 0.7, ease: EASE } },
};

// Broadcast-style wipe for the name; plain fade when reduced motion is requested.
const nameWipe: Variants = {
  enter: { opacity: 0, clipPath: "inset(-30% 100% -30% 0%)" },
  center: { opacity: 1, clipPath: "inset(-30% -10% -30% 0%)", transition: { duration: 0.7, ease: EASE } },
};
const nameFade: Variants = {
  enter: { opacity: 0 },
  center: { opacity: 1, transition: { duration: 0.4 } },
};

const subscribeFullscreen = (cb: () => void) => {
  document.addEventListener("fullscreenchange", cb);
  return () => document.removeEventListener("fullscreenchange", cb);
};
const noopSubscribe = () => () => {};

function useFullscreen() {
  const isFullscreen = useSyncExternalStore(subscribeFullscreen, () => document.fullscreenElement !== null, () => false);
  const supported = useSyncExternalStore(noopSubscribe, () => document.fullscreenEnabled, () => false);
  return { isFullscreen, supported };
}

/** True once the pointer/keyboard has been still for IDLE_MS while `enabled`. */
function useIdle(enabled: boolean) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    const events = ["pointermove", "pointerdown", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, wake, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, wake));
    };
  }, [enabled]);
  return enabled && idle;
}

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

export function PlayerPresentation({
  players,
  initialIndex,
  brand,
  roles,
  fullscreenKey = false,
}: {
  players: PresentationPlayer[];
  initialIndex: number;
  brand: PresentationBrand;
  /** Roles the player list can filter by, in display order. */
  roles: readonly PresentationRole[];
  /** F toggles fullscreen (ignored while typing, with modifier keys, or when an overlay is open). */
  fullscreenKey?: boolean;
}) {
  const total = players.length;
  const [[index, direction], setPosition] = useState<[number, number]>([initialIndex, 0]);
  const [panel, setPanel] = useState<"search" | "list" | null>(null);
  const { isFullscreen, supported: fullscreenSupported } = useFullscreen();
  const idle = useIdle(isFullscreen);
  const reduceMotion = useReducedMotion();
  const player = players[index];

  const goTo = useCallback(
    (next: number) =>
      setPosition(([current, dir]) => {
        const target = Math.min(Math.max(next, 0), total - 1);
        return target === current ? [current, dir] : [target, Math.sign(target - current)];
      }),
    [total],
  );

  const select = useCallback(
    (next: number) => {
      goTo(next);
      setPanel(null);
    },
    [goTo],
  );

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      setPanel(null);
      void document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    }
  }, []);

  // Keep ?p= in step so a refresh or a shared link lands on the same player.
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("p", String(index + 1));
    window.history.replaceState(null, "", url);
  }, [index]);

  // Keyboard and presentation clickers (which send PageUp/PageDown).
  useEffect(() => {
    if (panel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        setPosition(([current, dir]) => (current < total - 1 ? [current + 1, 1] : [current, dir]));
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        setPosition(([current, dir]) => (current > 0 ? [current - 1, -1] : [current, dir]));
      } else if (fullscreenKey && (e.key === "f" || e.key === "F") && !e.repeat && document.fullscreenEnabled) {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel, total, fullscreenKey, toggleFullscreen]);

  // Warm the neighbouring photos at the same rendition the frame will request.
  useEffect(() => {
    for (const i of [index + 1, index - 1]) {
      const src = players[i]?.photo;
      if (!src) continue;
      const img = new window.Image();
      img.sizes = PHOTO_SIZES;
      img.srcset = PHOTO_WIDTHS.map((w) => `${src}?w=${w} ${w}w`).join(", ");
    }
  }, [index, players]);

  if (!player) return null;

  const showChrome = !isFullscreen;

  return (
    <div data-presentation className={cn("fixed inset-0 z-50 flex flex-col overflow-hidden text-white antialiased", idle && "cursor-none")}>
      <VictoryBackdrop />

      {/* Header: league lockup and controls */}
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-3 px-[clamp(1rem,3vw,3.5rem)] pt-[clamp(0.75rem,2.4vh,2.25rem)]">
        <div className="flex min-w-0 items-center gap-3 wide:gap-4">
          <VictoryCrest className="h-10 w-9 drop-shadow-[0_0_16px_rgb(212_167_44/0.5)] wide:h-[clamp(2.75rem,5.5vh,4rem)] wide:w-[clamp(2.5rem,5vh,3.65rem)]" />
          <div className="min-w-0 leading-tight">
            <p className="text-[clamp(0.68rem,1.05vw,1.15rem)] font-extrabold tracking-[0.12em] sm:tracking-[0.18em]">
              {brand.title[0]}
              {brand.title[1] !== undefined && (
                <>
                  <br className="sm:hidden" />
                  {` ${brand.title[1]}`}
                </>
              )}
            </p>
            <p className="mt-1 text-[clamp(0.6rem,0.85vw,0.95rem)] font-bold tracking-[0.34em] text-gold">{brand.season}</p>
          </div>
        </div>

        <div className={cn("flex shrink-0 items-center gap-2 transition-opacity duration-500 wide:gap-3", idle && "opacity-0")}>
          {showChrome && (
            <>
              <ChromeButton label="Search Player" icon={<Search />} onClick={() => setPanel("search")} />
              <ChromeButton label="Player List" icon={<List />} onClick={() => setPanel("list")} />
            </>
          )}
          {fullscreenSupported && (
            <ChromeButton
              label={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              icon={isFullscreen ? <Minimize /> : <Maximize />}
              onClick={toggleFullscreen}
              tone={isFullscreen ? "quiet" : "gold"}
            />
          )}
        </div>
      </header>

      {/* Stage */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center gap-[2.4dvh] px-[clamp(1rem,6.5vw,8rem)] wide:grid wide:grid-cols-[44%_minmax(0,1fr)] wide:gap-[clamp(2rem,4vw,6rem)]">
        <PhotoFrame player={player} direction={direction} isFullscreen={isFullscreen} />

        <div className="flex w-full min-w-0 flex-col items-center text-center wide:items-start wide:text-left">
          <BrandLockup brand={brand} />

          <p className="flex items-center gap-3 text-[clamp(0.68rem,1.05vw,1.2rem)] font-bold tracking-[0.42em] text-gold-light">
            <span className="h-px w-[clamp(1.5rem,3.2vw,4.5rem)] bg-gradient-to-r from-transparent to-gold" aria-hidden="true" />
            PLAYER INTRODUCTION
            <span className="h-px w-[clamp(1.5rem,3.2vw,4.5rem)] bg-gradient-to-l from-transparent to-gold" aria-hidden="true" />
          </p>

          <div className="mt-[1.6dvh] grid w-full">
            <AnimatePresence initial={false}>
              <m.div
                key={player.id}
                variants={identityVariants}
                initial="enter"
                animate="center"
                exit="exit"
                className="flex min-w-0 flex-col items-center [grid-area:1/1] wide:items-start"
              >
                <m.div variants={reduceMotion ? nameFade : nameWipe} className="w-full">
                  <PlayerName name={player.name} large={isFullscreen} />
                </m.div>
                <m.span
                  variants={underlineVariants}
                  className="mt-[1.4dvh] block h-[3px] w-[min(70%,30rem)] origin-center rounded-full bg-[linear-gradient(90deg,transparent,#f5d98a_25%,#d4a72c_60%,transparent)] shadow-[0_0_18px_rgb(245_217_138/0.7)] wide:origin-left wide:bg-[linear-gradient(90deg,#f5d98a,#d4a72c_45%,transparent)]"
                  aria-hidden="true"
                />
                {player.role && (
                  <m.span
                    variants={riseVariants}
                    className="relative mt-[2.6dvh] inline-flex items-center overflow-hidden rounded-full bg-[linear-gradient(135deg,#fbe7a8_0%,#e2b94a_35%,#c8961e_70%,#a87916_100%)] px-[clamp(1.25rem,2.2vw,2.6rem)] py-[clamp(0.45rem,1.1vh,0.95rem)] text-[clamp(0.85rem,1.6vw,1.95rem)] font-black tracking-[0.24em] text-[#111827] shadow-[0_12px_44px_-10px_rgb(212_167_44/0.85),inset_0_1px_0_rgb(255_255_255/0.6),inset_0_-2px_0_rgb(0_0_0/0.15)]"
                  >
                    <span className="absolute inset-y-0 left-0 w-1/2 bg-[linear-gradient(100deg,transparent,rgb(255_255_255/0.35),transparent)]" aria-hidden="true" />
                    <span className="relative">{player.role}</span>
                  </m.span>
                )}
              </m.div>
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Navigation: arrows at the screen edges side by side, beside the counter when stacked */}
      <footer className="relative z-10 flex shrink-0 items-center justify-center gap-[clamp(0.75rem,4vw,2rem)] px-4 pt-[1.5dvh] pb-[clamp(0.5rem,1.4vh,1.1rem)] wide:static">
        <NavButton direction="previous" disabled={index === 0} quiet={isFullscreen} hidden={idle} onClick={() => goTo(index - 1)} />
        <p className="relative z-10 flex items-center gap-[clamp(0.6rem,1.2vw,1.25rem)] rounded-full border border-gold/25 bg-black/35 px-[clamp(1rem,1.8vw,2rem)] py-[clamp(0.45rem,0.9vh,0.75rem)] text-[clamp(0.8rem,1.1vw,1.3rem)] font-bold tracking-[0.28em] whitespace-nowrap tabular-nums backdrop-blur-md">
          <span className="text-white/55">PLAYER</span>
          <span className="text-[1.25em] text-gold-light">{padPosition(index + 1, total)}</span>
          <span className="text-white/35">/ {padPosition(total, total)}</span>
        </p>
        <NavButton direction="next" disabled={index === total - 1} quiet={isFullscreen} hidden={idle} onClick={() => goTo(index + 1)} />
      </footer>

      <CreatorCredit />

      <p className="sr-only" aria-live="polite">
        {`${player.name}${player.role ? `, ${player.role.toLowerCase()}` : ""}. Player ${index + 1} of ${total}.`}
      </p>

      <AnimatePresence>
        {panel === "search" && showChrome && (
          <PresentationSearch key="search" players={players} currentIndex={index} onSelect={select} onClose={() => setPanel(null)} />
        )}
        {panel === "list" && showChrome && (
          <PresentationPlayerList key="list" players={players} roles={roles} currentIndex={index} onSelect={select} onClose={() => setPanel(null)} />
        )}
      </AnimatePresence>
    </div>
  );
}

/** Arched portrait window: double gold rule, a crest at the keystone and a plinth beneath, like a trophy cabinet. */
function PhotoFrame({ player, direction, isFullscreen }: { player: PresentationPlayer; direction: number; isFullscreen: boolean }) {
  return (
    <div
      className={cn(
        "relative aspect-[9/10] w-[min(68vw,36dvh)] shrink-0 wide:w-auto wide:justify-self-center",
        isFullscreen ? "wide:h-[min(78vh,45vw,calc(100dvh-9rem))]" : "wide:h-[min(72vh,43vw,calc(100dvh-11rem))]",
      )}
    >
      {/* amber halo and the light pool on the plinth */}
      <div className="absolute -inset-[12%] rounded-[50%] bg-[radial-gradient(closest-side,rgb(255_190_92/0.26),rgb(214_150_47/0.08)_60%,transparent)] blur-2xl" aria-hidden="true" />

      <div className="victory-arch relative h-full w-full bg-[linear-gradient(180deg,#fff0c2_0%,#d9a441_30%,#7a5514_62%,#e8b65a_100%)] p-[clamp(2px,0.22vw,4px)] shadow-[0_30px_60px_-12px_rgb(0_0_0/0.85),0_0_36px_rgb(214_150_47/0.35)]">
        <div className="victory-arch h-full w-full bg-[#0b0906] p-[clamp(4px,0.45vw,8px)]">
          <div className="victory-arch h-full w-full bg-[linear-gradient(180deg,#f6d58c,#9b6e1f)] p-px">
            <div className="victory-arch relative h-full w-full overflow-hidden bg-[#100c08]">
              <AnimatePresence initial={false} custom={direction}>
                <m.div key={player.id} custom={direction} variants={photoVariants} initial="enter" animate="center" exit="exit" className="absolute inset-0">
                  <PlayerPhoto
                    src={player.photo}
                    name={player.name}
                    sizes={PHOTO_SIZES}
                    priority
                    stage
                    tone="amber"
                    retry
                    framing={player.framing}
                    alt={`${player.name}, Victory Cup Season 2 player`}
                  />
                </m.div>
              </AnimatePresence>
              {/* warm top light and floor shade */}
              <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgb(255_220_150/0.10),transparent_25%,transparent_72%,rgb(0_0_0/0.42))]" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>

      {/* keystone crest */}
      <VictoryCrest className="absolute top-0 left-1/2 h-[clamp(2.1rem,4.6vh,3.4rem)] w-[clamp(1.9rem,4.2vh,3.1rem)] -translate-x-1/2 -translate-y-[58%] drop-shadow-[0_0_14px_rgb(255_190_92/0.6)]" />
      {/* plinth */}
      <div className="absolute inset-x-[-5%] -bottom-[clamp(0.55rem,1.2vh,0.9rem)] h-[clamp(0.55rem,1.2vh,0.9rem)] rounded-[2px] bg-[linear-gradient(180deg,#f6d58c,#a8771f_55%,#5e400e)] shadow-[0_10px_30px_rgb(0_0_0/0.7),0_0_20px_rgb(214_150_47/0.35)]" aria-hidden="true" />
      <div className="absolute inset-x-[8%] -bottom-[clamp(1.7rem,3.4vh,2.6rem)] h-[clamp(1rem,2vh,1.6rem)] rounded-[50%] bg-[radial-gradient(closest-side,rgb(255_196_102/0.45),transparent)] blur-md" aria-hidden="true" />
    </div>
  );
}

const CREATOR = { name: "Deepti Ranjan", handle: "ideeptiranjan", url: "https://instagram.com/ideeptiranjan" } as const;

/** Creator signature under the navigation: quiet, always visible, never over the stage. */
function CreatorCredit() {
  return (
    <div className="relative z-10 flex shrink-0 flex-col items-center gap-[0.2rem] px-4 pb-[max(clamp(0.6rem,1.8vh,1.6rem),env(safe-area-inset-bottom))] text-[clamp(0.66rem,0.78vw,0.85rem)] leading-tight">
      {/* edgeless shade so pitch lines in the artwork never run through the signature */}
      <span className="pointer-events-none absolute inset-x-0 top-[-0.9rem] bottom-[-0.2rem] mx-auto w-[min(24rem,92vw)] bg-[radial-gradient(50%_50%_at_50%_42%,rgb(6_5_4/0.97)_0%,rgb(6_5_4/0.9)_55%,rgb(6_5_4/0.5)_80%,transparent_100%)]" aria-hidden="true" />
      <p className="relative font-medium tracking-[0.14em] text-[#e9dcc0]/55">
        Made by <span className="text-gold-light/85">{CREATOR.name}</span>
      </p>
      {/* small text, but the invisible ::after extends the tap area to a comfortable touch target */}
      <a
        href={CREATOR.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${CREATOR.name} on Instagram, @${CREATOR.handle} (opens in a new tab)`}
        className="group relative inline-flex items-center gap-1.5 rounded-sm px-1 font-semibold after:absolute after:-inset-x-2 after:-inset-y-2.5 after:content-[''] tracking-[0.06em] text-gold/80 transition-colors duration-300 hover:text-gold-light focus-visible:text-gold-light focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
      >
        <InstagramGlyph className="size-[1.05em] shrink-0 opacity-85 transition-opacity group-hover:opacity-100" />
        <span className="underline decoration-gold/30 underline-offset-[3px] transition-colors group-hover:decoration-gold-light">@{CREATOR.handle}</span>
      </a>
    </div>
  );
}

/** Tournament lockup above the introduction; only where there is height for it. */
function BrandLockup({ brand }: { brand: PresentationBrand }) {
  return (
    <div className="mb-[3vh] hidden items-center gap-4 wide:[@media(min-height:600px)]:flex">
      <VictoryCrest className="h-[clamp(3rem,6.5vh,4.75rem)] w-[clamp(2.75rem,5.9vh,4.3rem)] drop-shadow-[0_0_20px_rgb(212_167_44/0.55)]" />
      <div className="leading-tight">
        {brand.eyebrow && <p className="mb-1.5 text-[clamp(0.58rem,0.78vw,0.85rem)] font-bold tracking-[0.42em] text-gold">{brand.eyebrow}</p>}
        <p className="text-[clamp(0.85rem,1.25vw,1.4rem)] font-black tracking-[0.2em] text-white">{brand.title.join(" ")}</p>
        <span className="mt-2 inline-flex rounded-full border border-gold/60 bg-gold/10 px-3 py-0.5 text-[clamp(0.6rem,0.8vw,0.9rem)] font-bold tracking-[0.3em] text-gold-light">
          {brand.season}
        </span>
      </div>
    </div>
  );
}

function PlayerName({ name, large }: { name: string; large: boolean }) {
  const { boxRef, textRef } = useFitText<HTMLHeadingElement>(name, 26, large ? 230 : 200);
  return (
    <div ref={boxRef} className="flex h-[clamp(5rem,15dvh,9rem)] w-full flex-col justify-end wide:h-[min(27vh,18rem)]">
      <h1
        ref={textRef}
        className="text-[clamp(2rem,6vw,6rem)] leading-[0.92] font-black tracking-[-0.015em] text-balance text-white uppercase [overflow-wrap:normal] drop-shadow-[0_6px_30px_rgb(0_0_0/0.65)]"
      >
        {name}
      </h1>
    </div>
  );
}

function ChromeButton({
  label,
  icon,
  onClick,
  tone = "default",
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  tone?: "default" | "gold" | "quiet";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "inline-flex h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold tracking-wide backdrop-blur-md transition-[background-color,border-color,box-shadow,color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:px-4 wide:h-[clamp(2.75rem,5vh,3.25rem)] [&_svg]:size-[1.1rem]",
        tone === "default" && "border-white/15 bg-[#130e08]/70 text-white/90 hover:border-gold/60 hover:text-white hover:shadow-[0_0_24px_-4px_rgb(212_167_44/0.55)]",
        tone === "gold" && "border-gold/80 bg-[linear-gradient(135deg,rgb(245_217_138/0.25),rgb(212_167_44/0.12))] text-gold-light shadow-[0_0_24px_-6px_rgb(212_167_44/0.7)] hover:border-gold-light hover:bg-gold/25 hover:shadow-[0_0_32px_-4px_rgb(212_167_44/0.9)]",
        tone === "quiet" && "border-white/10 bg-transparent text-white/55 hover:text-white",
      )}
    >
      <span className={tone === "default" ? "text-gold" : undefined} aria-hidden="true">
        {icon}
      </span>
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function NavButton({
  direction,
  disabled,
  quiet,
  hidden,
  onClick,
}: {
  direction: "previous" | "next";
  disabled: boolean;
  quiet: boolean;
  hidden: boolean;
  onClick: () => void;
}) {
  const next = direction === "next";
  const Icon = next ? ChevronRight : ChevronLeft;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={next ? "Next player" : "Previous player"}
      className={cn(
        "group relative z-10 grid size-12 shrink-0 place-items-center rounded-full border border-gold/45 bg-[#130e08]/65 text-gold-light backdrop-blur-md transition-[opacity,background-color,border-color,box-shadow,transform] duration-300 hover:border-gold hover:bg-gold/15 hover:shadow-[0_0_34px_-2px_rgb(212_167_44/0.75)] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:pointer-events-none disabled:opacity-25",
        "wide:absolute wide:top-1/2 wide:size-[clamp(3.25rem,6.2vh,4.5rem)] wide:-translate-y-1/2",
        next ? "wide:right-[clamp(0.75rem,1.4vw,2rem)]" : "wide:left-[clamp(0.75rem,1.4vw,2rem)]",
        quiet && "border-white/20 bg-black/20 text-white/70",
        hidden && "opacity-0 disabled:opacity-0",
      )}
    >
      <Icon className={cn("size-6 transition-transform duration-300 wide:size-7", next ? "group-hover:translate-x-0.5" : "group-hover:-translate-x-0.5")} aria-hidden="true" />
    </button>
  );
}
