import type { PhotoFraming } from "@/config/victory-cup-photo-framing";

/** What a player-introduction screen needs to know about one player. Nothing else is sent to the browser. */
export interface PresentationPlayer {
  id: string;
  name: string;
  /** Display label, e.g. "BATSMAN"; null when the role is missing or not recognised. */
  role: string | null;
  /** Same-origin photo path, or null for the initials placeholder. */
  photo: string | null;
  /** Team name, only when the tournament has valid team assignments. */
  team?: string | null;
  /** Face-aware framing for this photo; absent = default framing. */
  framing?: PhotoFraming;
}

/** A role the player list can filter by: `label` matches PresentationPlayer.role, `filter` is the chip text. */
export interface PresentationRole {
  label: string;
  filter: string;
}

/** Tournament identity shown on the screen. */
export interface PresentationBrand {
  /** Header title; with two parts the second wraps onto its own line on phones. */
  title: readonly [string] | readonly [string, string];
  season: string;
  /** Small line above the title in the main lockup (e.g. the tournament's home). */
  eyebrow?: string;
}
