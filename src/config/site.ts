export const site = {
  name: "Victory Cup",
  nameUpper: "VICTORY CUP",
  subtitle: "Cricket Tournament",
  subtitleUpper: "CRICKET TOURNAMENT",
  season: "Season 2",
  seasonUpper: "SEASON 2",
  short: "Victory Cup",
  title: "Victory Cup – Cricket Tournament | Season 2",
  description:
    "Victory Cup cricket tournament, Season 2: the 104 auction players, eight teams with their owners and icon players, the live player auction and team squads.",
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, ""),
  playersPerPage: 12,
} as const;

export const navItems = [
  { href: "/", label: "Home", short: "Home" },
  { href: "/players", label: "Players", short: "Players" },
  { href: "/teams", label: "Teams", short: "Teams" },
  { href: "/fixtures", label: "Fixtures", short: "Fixtures" },
  { href: "/results", label: "Results", short: "Results" },
  { href: "/tournament-info", label: "Tournament Info", short: "Info" },
] as const;

export type NavHref = (typeof navItems)[number]["href"];
