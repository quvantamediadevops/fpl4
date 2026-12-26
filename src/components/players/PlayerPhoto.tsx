"use client";

import Image from "next/image";
import { useCallback, useState, type CSSProperties } from "react";
import type { PhotoCrop, PhotoFraming } from "@/config/victory-cup-photo-framing";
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
  /** "amber" for the Victory Cup presentation screen; every other screen uses navy. */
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
  /** Stage photo (true): the framing with its zoom. Thumbnail (false): the face-centred thumbnail crop when one is
   *  measured, otherwise the framing's position only. */
  zoom?: boolean;
  /** Placeholder colours: "amber" on the Victory Cup presentation. */
  tone?: "navy" | "amber";
  /** Image description; defaults to "<name>, Victory Cup Season 2 player". */
  alt?: string;
  priority?: boolean;
  className?: string;
  /** Dark placeholder and frame-scaled initials, for the presentation screen. */
  stage?: boolean;
}) {
  const crop = cropFor(framing, zoom);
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
        alt={alt ?? `${name}, Victory Cup Season 2 player`}
        fill
        sizes={!zoom && crop?.zoom ? scaledSizes(sizes, crop.zoom) : sizes}
        priority={priority}
        loading={priority ? undefined : "lazy"}
        onError={handleError}
        onLoad={() => setLoaded(true)}
        className={cn(
          "object-cover object-[50%_22%] transition-[opacity,transform] duration-500",
          loaded ? "opacity-100" : "opacity-0",
          className,
        )}
        style={cropStyle(crop)}
      />
    </>
  );
}

function cropFor(framing: PhotoFraming | undefined, zoom: boolean): PhotoCrop | undefined {
  if (!framing) return undefined;
  return zoom ? framing : (framing.thumb ?? { x: framing.x, y: framing.y });
}

function cropStyle(crop: PhotoCrop | undefined): CSSProperties | undefined {
  if (!crop) return undefined;
  const style: CSSProperties = { objectPosition: `${crop.x}% ${crop.y}%` };
  if (crop.zoom && crop.zoom > 1) {
    style.transform = `scale(${crop.zoom})`;
    style.transformOrigin = `${crop.ox ?? 50}% ${crop.oy ?? 50}%`;
  }
  return style;
}

/** A zoomed thumbnail shows a smaller part of the photo, so it asks for a proportionally larger image ("48px" → "116px"). */
function scaledSizes(sizes: string, zoom: number): string {
  const px = /^(\d+)px$/.exec(sizes.trim());
  return px ? `${Math.ceil(Number(px[1]) * zoom)}px` : sizes;
}
