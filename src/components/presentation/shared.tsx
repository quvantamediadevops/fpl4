"use client";

import { useEffect, useRef, type RefObject } from "react";
import { PlayerPhoto } from "@/components/players/PlayerPhoto";
import type { PresentationPlayer } from "./types";

/** Broadcast numbering: "01" of "89", "01" of "104" (always at least two digits). */
export function padPosition(n: number, total: number): string {
  void total;
  return String(n).padStart(2, "0");
}

export function PlayerThumb({ player, className = "size-12" }: { player: Pick<PresentationPlayer, "name" | "photo" | "framing">; className?: string }) {
  return (
    <span className={`relative block shrink-0 overflow-hidden rounded-xl bg-[#140f09] ring-1 ring-gold/30 ${className}`}>
      <PlayerPhoto src={player.photo} name={player.name} sizes="56px" stage tone="amber" retry framing={player.framing} zoom={false} alt={player.name} />
    </span>
  );
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Modal behaviour: initial focus, Escape to close, Tab kept inside, focus returned on close. */
export function useDialog(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (el.querySelector<HTMLElement>("[data-autofocus]") ?? el).focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        e.preventDefault();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    el.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("keydown", onKey);
      previous?.focus({ preventScroll: true });
    };
  }, [ref]);
}
