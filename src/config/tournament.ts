import type { Fixture, MatchResult, Team, TournamentDetails } from "@/types/tournament";
import { victoryCup, victoryCupRules } from "./victory-cup";

/*
 * Official Victory Cup teams, owners and icon players, exactly as supplied by the organisers.
 * Every page and the auction read this list; nothing else hardcodes teams.
 *
 * Logos: the organisers' own artwork under /public/victory-cup/teams (unchanged copies). A team
 * without a supplied logo shows its monogram until the file is added here.
 */
export const teams: Team[] = [
  {
    number: 1,
    slug: "jagganath-warriors",
    name: "JAGGANATH WARRIORS",
    short: "JAGGANATH",
    owner: "Sagar Pradhan",
    icon: "Sudarshan Barik",
    monogram: "JW",
    // Artwork not supplied yet: monogram until /victory-cup/teams/jagganath-warriors.* is added.
  },
  {
    number: 2,
    slug: "star-xi",
    name: "STAR XI",
    short: "STAR XI",
    owner: "Raja",
    icon: "Rakesh",
    monogram: "SXI",
    logo: "/victory-cup/teams/star-xi.jpeg",
  },
  {
    number: 3,
    slug: "bajrang-monks",
    name: "BAJRANG MONKS",
    short: "BAJRANG",
    owner: "Pradyumna Dora",
    coOwner: "Raja",
    icon: "Sachin",
    monogram: "BM",
    logo: "/victory-cup/teams/bajrang-monks.jpeg",
  },
  {
    number: 4,
    slug: "team-rkct",
    name: "TEAM RKCT",
    short: "RKCT",
    owner: "Ashutosh",
    coOwner: "Chiku",
    icon: "Ayush",
    monogram: "RKCT",
    logo: "/victory-cup/teams/team-rkct.jpeg",
  },
  {
    number: 5,
    slug: "royal-boyzz",
    name: "ROYAL BOYZZ",
    short: "ROYAL BOYZZ",
    owner: "Durga",
    coOwner: "Raja",
    icon: "Sushant Sinku",
    monogram: "RB",
    logo: "/victory-cup/teams/royal-boyzz.jpeg",
  },
  {
    number: 6,
    slug: "maa-tarini-cricket-team",
    name: "MAA TARINI CRICKET TEAM",
    short: "MTCT",
    owner: "Suresh",
    icon: "Vijay",
    monogram: "MTCT",
    // Artwork not supplied yet: monogram until /victory-cup/teams/maa-tarini-cricket-team.* is added.
  },
  {
    number: 7,
    slug: "omm-sai-ram",
    name: "OMM SAI RAM",
    short: "OMM SAI RAM",
    owner: "Dhiraj",
    icon: "AJU",
    monogram: "OSR",
    logo: "/victory-cup/teams/omm-sai-ram.svg",
  },
  {
    number: 8,
    // Renamed from CHAMPIONS CRICKET TEAM. The slug, monogram and logo file keep the original name:
    // the slug is the team's ID in the auction database (bids, sales, icon player).
    slug: "champions-cricket-team",
    name: "CHAMPION IG CLUB",
    short: "CHAMPION IG",
    owner: "Silu",
    coOwner: "Raja",
    icon: "RAJA (Soubhagya)",
    monogram: "CCT",
    logo: "/victory-cup/teams/champions-cricket-team.svg",
  },
];

/** Not announced yet: the pages show an empty state until official entries are added here. */
export const fixtures: Fixture[] = [];

export const results: MatchResult[] = [];

/** Number of participating teams, derived from the team list (8). */
export const teamCount = teams.length;

/**
 * Victory Cup details. Venue, dates, prizes, fees and contacts are not announced yet: the site shows
 * "to be announced" until the organisers' official values are entered here.
 */
export const tournament: TournamentDetails = {
  name: victoryCup.name,
  subtitle: victoryCup.subtitle,
  season: victoryCup.season,
  venue: null,
  auction: { date: null, time: null, budget: victoryCupRules.teamBudget },
  matchStart: null,
  deadlines: null,
  prizes: null,
  fees: null,
  contacts: [],
};
