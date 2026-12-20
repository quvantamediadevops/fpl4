"use client";

import Image from "next/image";
import { useCallback, useState, type CSSProperties } from "react";
import type { PhotoFraming } from "@/config/victory-cup-photo-framing";
import { cn, initials } from "@/lib/utils";

/** Initials avatar used when a photo is missing, private or fails to load. Never a stock image. */
export function PlayerAvatarFallback({
  name,
  className,
  large = false,
  tone = "navy",
}: {
  name: string;
  className?: string;
  /** Scales the initials with the frame (presentation screen); default sizing suits cards. */
  large?: boolean;
  /** "amber" for the Victory Cup presentation; FPL screens keep navy. */
  tone?: "navy" | "amber";
}) {
  return (
    <div
      className={cn(
        "absolute inset-0 overflow-hidden",
        tone === "amber"
          ? "bg-[radial-gradient(110%_70%_at_50%_18%,#3a2a14_0%,#140f09_70%)]"
          : "bg-[radial-gradient(110%_70%_at_50%_18%,#253247_0%,#111827_70%)]",
        large && "[container-type:inline-size]",
        className,
      )}
      role="img"
      aria-label={`${name} – photo not available`}
    >
      <svg viewBox="0 0 100 125" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <path d="M16 0c24 32 24 93 0 125M84 0c-24 32-24 93 0 125" fill="none" stroke="#D4A72C" strokeOpacity="0.35" strokeDasharray="0.5 3.2" strokeLinecap="round" strokeWidth="1.1" />
      </svg>
      <span
        className={cn(
          "absolute top-[38%] left-1/2 flex aspect-square -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-gold/60 shadow-[0_0_0_6px_rgb(212_167_44/0.08)]",
          tone === "amber" ? "bg-[#140f09]" : "bg-[#0b1220]",
          large ? "w-[56%]" : "w-[44%] max-w-32",
        )}
      >
        <span className={cn("font-black tracking-tight text-[#F5D98A]", large ? "text-[20cqw]" : "text-[clamp(1rem,6.5vw,2.1rem)]")}>
          {initials(name)}
        </span>
      </span>
    </div>
  );
}

export function PlayerPhoto({
  src,
  name,
  sizes,
  priority = false,
  className,
  stage = false,
  tone = "navy",
  alt,
  retry = false,
  framing,
  zoom = true,
}: {
  src: string | null;
  name: string;
  sizes: string;
  /** Ask once more after a short pause before falling back to initials (a temporary error is answered 503). */
  retry?: boolean;
  /** Face-aware position (and optional zoom) for this photo; default keeps the top-third framing. */
  framing?: PhotoFraming;
  /** Apply the framing's zoom (stage photo); thumbnails use the position only. */
  zoom?: boolean;
  /** Placeholder colours: "amber" on the Victory Cup presentation. */
  tone?: "navy" | "amber";
  /** Image description; defaults to the FPL Season 4 wording used on the FPL pages. */
  alt?: string;
  priority?: boolean;
  className?: string;
  /** Dark placeholder and frame-scaled initials, for the presentation screen. */
  stage?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const handleError = useCallback(() => {
    if (retry && attempt === 0) window.setTimeout(() => setAttempt(1), 1500);
    else setFailed(true);
  }, [retry, attempt]);

  // Catches load/error events that fired before hydration attached handlers.
  const ref = useCallback(
    (img: HTMLImageElement | null) => {
      if (img?.complete) {
        if (img.naturalWidth === 0) handleError();
        else setLoaded(true);
      }
    },
    [handleError],
  );

  if (!src || failed) return <PlayerAvatarFallback name={name} large={stage} tone={tone} />;

  return (
    <>
      {!loaded && (
        <div
          className={cn(
            "absolute inset-0 animate-pulse",
            !stage ? "bg-[linear-gradient(160deg,#f1f5f9,#e2e8f0)]" : tone === "amber" ? "bg-[linear-gradient(160deg,#2a1e10,#140f09)]" : "bg-[linear-gradient(160deg,#162033,#0b1220)]",
          )}
          aria-hidden="true"
        />
      )}
      <Image
        key={attempt}
        ref={ref}
        src={src}
        alt={alt ?? `${name}, Fertilizer Premier League Season 4 player`}
        fill
        sizes={sizes}
        priority={priority}
        loading={priority ? undefined : "lazy"}
        onError={handleError}
        onLoad={() => setLoaded(true)}
        className={cn(
          "object-cover object-[50%_22%] transition-[opacity,transform] duration-500",
          loaded ? "opacity-100" : "opacity-0",
          className,
        )}
        style={framingStyle(framing, zoom)}
      />
    </>
  );
}

function framingStyle(framing: PhotoFraming | undefined, zoom: boolean): CSSProperties | undefined {
  if (!framing) return undefined;
  const style: CSSProperties = { objectPosition: `${framing.x}% ${framing.y}%` };
  if (zoom && framing.zoom && framing.zoom > 1) {
    style.transform = `scale(${framing.zoom})`;
    style.transformOrigin = `${framing.ox ?? 50}% ${framing.oy ?? 50}%`;
  }
  return style;
}
