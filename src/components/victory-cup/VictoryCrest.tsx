import { useId } from "react";
import { cn } from "@/lib/utils";

// Laurel leaves around the monogram: six per side on an arc, each turned along the arc.
const LEAVES = Array.from({ length: 6 }, (_, i) => {
  const deg = 118 + i * 21; // from lower left up to upper left
  const rad = (deg * Math.PI) / 180;
  return { x: 20 + 11.6 * Math.cos(rad), y: 19.4 + 11.6 * Math.sin(rad), r: deg + 90 };
}).flatMap((l) => [l, { x: 40 - l.x, y: l.y, r: 180 - l.r }]);

/** Victory Cup – Season 2 crest (navy and gold). Used until an official tournament logo is supplied. */
export function VictoryCrest({ className }: { className?: string }) {
  const id = useId();
  const gold = `vc-gold-${id}`;
  const rim = `vc-rim-${id}`;
  return (
    <svg viewBox="0 0 40 44" aria-hidden="true" className={cn("shrink-0", className)}>
      <defs>
        <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FDF0C4" />
          <stop offset="0.45" stopColor="#E0B544" />
          <stop offset="1" stopColor="#9C7415" />
        </linearGradient>
        <linearGradient id={rim} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F5D98A" />
          <stop offset="0.5" stopColor="#B8891E" />
          <stop offset="1" stopColor="#F5D98A" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="19.4" r="17.6" fill="#0A1A44" stroke={`url(#${rim})`} strokeWidth="1.6" />
      <circle cx="20" cy="19.4" r="15.2" fill="none" stroke="#C99A28" strokeWidth="0.45" strokeOpacity="0.75" />
      {LEAVES.map((l, i) => (
        <ellipse key={i} cx={l.x} cy={l.y} rx="2.05" ry="0.82" transform={`rotate(${l.r} ${l.x} ${l.y})`} fill={`url(#${gold})`} />
      ))}
      <path d="M20 5.9l.95 1.95 2.15.31-1.55 1.51.37 2.14L20 10.8l-1.92 1.01.37-2.14-1.55-1.51 2.15-.31z" fill="#F5D98A" />
      <text x="20" y="23.3" textAnchor="middle" fontSize="10.2" fontWeight="900" letterSpacing="0.5" fill={`url(#${gold})`} fontFamily="inherit">
        VC
      </text>
      <path d="M8.6 34.2h22.8l-2.4 3.1 2.4 3.1H8.6l2.4-3.1z" fill={`url(#${gold})`} />
      <text x="20" y="38.75" textAnchor="middle" fontSize="4.1" fontWeight="900" letterSpacing="0.9" fill="#0A1A44" fontFamily="inherit">
        II
      </text>
    </svg>
  );
}
