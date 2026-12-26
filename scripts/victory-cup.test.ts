// Victory Cup – Season 2 data rules. Run: npm run test:victory-cup
import assert from "node:assert/strict";
import { test } from "node:test";
import imageLoader from "@/lib/image-loader";
import { parseVictoryCupRange } from "@/lib/env";
import { mapVictoryHeaders } from "@/lib/google-sheets";
import {
  buildVictoryDataset,
  normalizeTeam,
  normalizeVictoryRole,
  testFixtureSize,
  validateVictoryDataset,
  victoryTestFixture,
} from "@/lib/victory-cup-data";
import { victoryCup } from "@/config/victory-cup";

const drive = (n: number) => `https://drive.google.com/open?id=${"A".repeat(20)}${String(n).padStart(4, "0")}`;
const columns = (rows: [string, string, string, string?][], serials?: string[]) => ({
  names: rows.map((r) => r[0]),
  photos: rows.map((r) => r[1]),
  roles: rows.map((r) => r[2]),
  teams: rows.some((r) => r[3] !== undefined) ? rows.map((r) => r[3] ?? "") : undefined,
  serials: serials ?? rows.map((_, i) => String(i + 1)),
});

test("sheet range: the header area to search, default A1:Z; tab and row limits honoured", () => {
  assert.deepEqual(parseVictoryCupRange(undefined), { tab: null, first: 1, last: null, from: "A", to: "Z" });
  assert.deepEqual(parseVictoryCupRange("Players!A1:E105"), { tab: "Players", first: 1, last: 105, from: "A", to: "E" });
  assert.deepEqual(parseVictoryCupRange("'Player List'!B2:F"), { tab: "Player List", first: 2, last: null, from: "B", to: "F" });
  for (const bad of ["E1:A", "A5:E3", "nonsense", "A:E1"]) assert.equal(parseVictoryCupRange(bad), null, bad);
});

test("columns are found by header text, in any order; other columns are ignored", () => {
  assert.deepEqual(mapVictoryHeaders(["Serial Number", "Player Name", "Photo URL / Drive Link", "Player Role", "Team Name"]), {
    serial: { column: "A", header: "Serial Number" },
    name: { column: "B", header: "Player Name" },
    photo: { column: "C", header: "Photo URL / Drive Link" },
    role: { column: "D", header: "Player Role" },
    team: { column: "E", header: "Team Name" },
  });
  const moved = mapVictoryHeaders(["Mobile", "Role", "Name", "S.No", "", "Team"], "B");
  assert.deepEqual([moved.role?.column, moved.name?.column, moved.serial?.column, moved.team?.column, moved.photo], ["C", "D", "E", "G", undefined]);
  assert.throws(() => mapVictoryHeaders(["Serial Number", "Player Name", "Photo"]), /Required column not found: role/);
  // Google Form responses: no serial or team column; private columns are never mapped.
  const form = mapVictoryHeaders(["Timestamp", "PLAYER NAME", "PLAYER PHOTO", "PLAYER MOB NO", "PLAYER TYPE ", "PLAYER REGISTRATION FEE: 100", "PAYMENT SCREENSHOT "]);
  assert.deepEqual(Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v!.column])), { name: "B", photo: "C", role: "E" });
  for (const priv of ["Mobile Number", "Phone", "Payment Photo", "Fee Screenshot", "UPI Transaction No", "Email"]) {
    assert.ok(!Object.values(mapVictoryHeaders(["Name", "Role", priv])).some((c) => c!.header === priv), priv);
  }
  assert.throws(() => mapVictoryHeaders(["Sl No", "Name", "Role", "Player Role"]), /Two columns look like the role column/);
});

test("tournament configuration", () => {
  assert.equal(victoryCup.name, "VICTORY CUP");
  assert.equal(victoryCup.season, "SEASON 2");
  assert.equal(victoryCup.location, "FERTILIZER");
  assert.equal(victoryCup.totalPlayers, 104);
  assert.equal(victoryCup.totalTeams, 8);
});

test("roles: four recognised roles, unambiguous spellings only, never a guess", () => {
  for (const [raw, role] of [
    ["Batsman", "BATSMAN"], ["batter", "BATSMAN"], ["BOWLER", "BOWLER"], ["All Rounder", "ALL-ROUNDER"], ["all-rounder", "ALL-ROUNDER"],
    ["Wicket Keeper", "WICKET-KEEPER"], ["wicket-keeper", "WICKET-KEEPER"], ["WK", "WICKET-KEEPER"], ["Keeper", "WICKET-KEEPER"],
  ] as const) assert.equal(normalizeVictoryRole(raw), role, raw);
  for (const raw of ["", "Captain", "Wicket Keeper Batsman", "Spinner", "Fast bowler"]) assert.equal(normalizeVictoryRole(raw), null, raw);
});

test("teams are trimmed and upper-cased; blank means no team", () => {
  assert.equal(normalizeTeam("  Royal   Strikers "), "ROYAL STRIKERS");
  assert.equal(normalizeTeam("   "), null);
  assert.equal(normalizeTeam(undefined), null);
});

test("dataset: names cleaned, identical rows merged, namesakes kept, rows without a name skipped", () => {
  const d = buildVictoryDataset(
    columns([
      ["  RAHUL   DAS ", drive(1), "Batsman", "Team A"], // all caps → title case
      ["Rahul Das", drive(1), "Batsman", "Team A"], // identical submission → merged
      ["Rahul Das", drive(2), "Bowler", "Team B"], // namesake with another photo → kept
      ["", drive(3), "Bowler", ""], // no name → skipped
      ["Amit", "", "Spinner", ""], // unrecognised role → kept, role null
      ["", "", "", ""], // empty row ignored
    ]),
  );
  assert.deepEqual(d.players.map((p) => [p.number, p.name, p.role, p.team]), [
    [1, "Rahul Das", "BATSMAN", "TEAM A"],
    [2, "Rahul Das", "BOWLER", "TEAM B"],
    [3, "Amit", null, null],
  ]);
  assert.equal(d.issues.mergedDuplicates, 1);
  assert.deepEqual(d.players.map((p) => p.serial), [1, 3, 5]);
  assert.equal(d.issues.skippedNoName, 1);
  assert.deepEqual(d.issues.unrecognisedRoles, ["Spinner"]);
  assert.equal(new Set(d.players.map((p) => p.id)).size, 3);
  assert.ok(d.players.every((p) => /^[0-9a-f]{8}$/.test(p.key)));
  assert.deepEqual(d.stats.teams, ["TEAM A", "TEAM B"]);
  assert.equal(d.stats.withPhoto, 2);
});

test("validation: exactly 104 valid players pass; problems are reported", () => {
  const rows: [string, string, string, string][] = Array.from({ length: 104 }, (_, i) => [`Player ${i + 1}`, drive(i + 10), "Bowler", `Team ${(i % 8) + 1}`]);
  const ok = validateVictoryDataset(buildVictoryDataset(columns(rows)), { expectedPlayers: 104, maxTeams: 8 });
  assert.deepEqual(ok.errors, []);

  const short = validateVictoryDataset(buildVictoryDataset(columns(rows.slice(0, 103))), { expectedPlayers: 104, maxTeams: 8 });
  assert.match(short.errors.join(), /103 players found; expected exactly 104/);

  const nineTeams = rows.map((r, i) => [r[0], r[1], r[2], `Team ${(i % 9) + 1}`] as [string, string, string, string]);
  assert.match(validateVictoryDataset(buildVictoryDataset(columns(nineTeams)), { expectedPlayers: 104, maxTeams: 8 }).errors.join(), /9 different team names/);

  const fplPhotoIds = new Set([`drive:${"A".repeat(20)}0010`]);
  const reuse = validateVictoryDataset(buildVictoryDataset(columns(rows)), { expectedPlayers: 104, maxTeams: 8, fplPhotoIds, fplNames: new Set(["player 2"]) });
  assert.match(reuse.errors.join(), /1 players use a photo file from the FPL Season 4 registrations \(#1\)/);
  assert.match(reuse.warnings.join(), /1 players share a name with an FPL Season 4 registration/);

  const noName = [...rows.slice(0, 103), ["", drive(999), "Bowler", "Team 1"] as [string, string, string, string]];
  assert.match(validateVictoryDataset(buildVictoryDataset(columns(noName)), { expectedPlayers: 104, maxTeams: 8 }).errors.join(), /1 rows have no player name/);

  const noRole = rows.map((r, i) => (i === 5 ? [r[0], r[1], "", r[3]] : r) as [string, string, string, string]);
  assert.match(validateVictoryDataset(buildVictoryDataset(columns(noRole)), { expectedPlayers: 104, maxTeams: 8 }).errors.join(), /1 players have no recognised role/);

  const dupe = [...rows.slice(0, 103), rows[0]!];
  const dupeReport = validateVictoryDataset(buildVictoryDataset(columns(dupe)), { expectedPlayers: 104, maxTeams: 8 });
  assert.match(dupeReport.warnings.join(), /1 duplicate rows .* merged/);
  assert.match(dupeReport.errors.join(), /103 players found; expected exactly 104/);
});

test("serial numbers: order the presentation; missing, invalid and repeated numbers are errors", () => {
  const rows: [string, string, string, string][] = Array.from({ length: 104 }, (_, i) => [`Player ${i + 1}`, "", "Batsman", ""]);
  const reversed = rows.map((_, i) => String(104 - i));
  const d = buildVictoryDataset(columns(rows, reversed));
  assert.equal(d.players[0]!.name, "Player 104");
  assert.deepEqual([d.players[0]!.number, d.players[0]!.serial], [1, 1]);
  assert.deepEqual(validateVictoryDataset(d, { expectedPlayers: 104, maxTeams: 8 }).errors, []);

  const bad = rows.map((_, i) => (i === 3 ? "" : i === 4 ? "4a" : i === 9 ? "9" : String(i + 1)));
  const errs = validateVictoryDataset(buildVictoryDataset(columns(rows, bad)), { expectedPlayers: 104, maxTeams: 8 }).errors.join("|");
  assert.match(errs, /2 players have a missing or invalid serial number/);
  assert.match(errs, /Serial numbers used more than once: 9/);
});

test("local test placeholders: 104, clearly labelled, no photos, never real data", () => {
  const f = victoryTestFixture(104);
  assert.equal(f.players.length, 104);
  assert.equal(f.players[0]!.name, "Test Player 001");
  assert.equal(f.players[103]!.name, "Test Player 104");
  assert.ok(f.players.every((p) => p.name.startsWith("Test Player ") && p.photoSource === null && p.team === null));
  assert.equal(new Set(f.players.map((p) => p.id)).size, 104);
  assert.deepEqual(validateVictoryDataset(f, { expectedPlayers: 104, maxTeams: 8 }).errors, []);
});

test("test placeholders are served only on localhost", () => {
  assert.equal(testFixtureSize("104", "localhost:8787"), 104);
  assert.equal(testFixtureSize("104", "127.0.0.1:8787"), 104);
  assert.equal(testFixtureSize("104", "cricket.deeptiranjan.com"), 0);
  assert.equal(testFixtureSize("104", "localhost.evil.example"), 0);
  assert.equal(testFixtureSize(undefined, "localhost:8787"), 0);
  assert.equal(testFixtureSize("abc", "localhost"), 0);
  assert.equal(testFixtureSize("9999", "localhost"), 0);
});

test("photo widths are requested from both tournaments' photo routes", () => {
  assert.equal(imageLoader({ src: "/api/victory-cup/photos/0a1b2c3d", width: 480 }), "/api/victory-cup/photos/0a1b2c3d?w=480");
  assert.equal(imageLoader({ src: "/api/photos/0a1b2c3d", width: 240 }), "/api/photos/0a1b2c3d?w=240");
  assert.equal(imageLoader({ src: "/icons/msct.webp", width: 240 }), "/icons/msct.webp");
});

// ---- photo framing config -------------------------------------------------------------------------------------
import { readFileSync } from "node:fs";
import { VICTORY_PHOTO_FRAMING } from "@/config/victory-cup-photo-framing";

test("photo framing: valid keys, positions within the photo, moderate zoom only", () => {
  const entries = Object.entries(VICTORY_PHOTO_FRAMING);
  assert.ok(entries.length > 0);
  const source = readFileSync(new URL("../src/config/victory-cup-photo-framing.ts", import.meta.url), "utf8");
  for (const [key, f] of entries) {
    assert.match(key, /^[0-9a-f]{8}$/, key);
    assert.equal(source.split(`"${key}":`).length - 1, 1, `key ${key} listed once`);
    for (const v of [f.x, f.y]) assert.ok(v >= 0 && v <= 100, `${key} position`);
    if (f.zoom !== undefined) {
      assert.ok(f.zoom > 1 && f.zoom <= 1.7, `${key} zoom ${f.zoom}`);
      for (const v of [f.ox, f.oy]) assert.ok(v !== undefined && v >= 0 && v <= 100, `${key} zoom origin`);
    }
    if (f.thumb) {
      // Face-centred thumbnail crop: inside the photo, zoom ≤ 3.2 (the thumbnail then asks for a larger image).
      for (const v of [f.thumb.x, f.thumb.y, f.thumb.ox ?? 50, f.thumb.oy ?? 50]) assert.ok(v >= 0 && v <= 100, `${key} thumbnail crop`);
      assert.ok(f.thumb.zoom === undefined || (f.thumb.zoom >= 1 && f.thumb.zoom <= 3.2), `${key} thumbnail zoom ${f.thumb.zoom}`);
    }
  }
});

// ---- photo route: temporary Google trouble is retried and never remembered as "no photo" -----------------------
import { generateKeyPairSync } from "node:crypto";
import { servePlayerPhoto } from "@/lib/photo-route";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
const FILE_ID = "A".repeat(28);

function withGoogle(thumbnail: () => Response | Promise<Response>) {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.PLAYER_PHOTOS = "on";
  process.env.GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL = `photo-test-${Math.random().toString(36).slice(2)}@example.iam.gserviceaccount.com`;
  process.env.GOOGLE_SHEETS_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const calls = { thumb: 0 };
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("oauth2")) return Response.json({ access_token: "test-token", expires_in: 3600 });
    if (url.includes("/drive/v3/files/") && !url.includes("alt=media"))
      return Response.json({ mimeType: "image/jpeg", size: "22", thumbnailLink: "https://lh3.googleusercontent.com/test=s220" });
    if (url.includes("googleusercontent")) { calls.thumb++; return thumbnail(); }
    if (url.includes("alt=media")) return new Response(null, { status: 500 });
    throw new Error("unexpected URL " + url);
  }) as typeof fetch;
  const store = new Map<string, Response>();
  (globalThis as { caches?: unknown }).caches = {
    default: { match: async (r: Request) => store.get(r.url)?.clone(), put: async (r: Request, res: Response) => void store.set(r.url, res) },
  };
  return { calls, store };
}
const ask = (key: string) =>
  servePlayerPhoto(new Request(`http://localhost/api/test/photos/${key}?w=480`), key, "/api/test/photos", async () => ({ kind: "drive", fileId: FILE_ID }));
const brokenBody = () => new Response(new ReadableStream({ start(c) { c.error(new DOMException("The operation was aborted due to timeout", "TimeoutError")); } }), { headers: { "content-type": "image/jpeg" } });

test("photo route: a download that dies mid-body is retried, then 503 no-store (not cached, not 404)", async () => {
  const { calls, store } = withGoogle(brokenBody);
  const res = await ask("0000aaaa");
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(calls.thumb, 2, "one retry");
  assert.equal(store.size, 0, "temporary failure is never cached");
});

test("photo route: a temporary failure that clears on retry serves the player's photo", async () => {
  let n = 0;
  const { calls, store } = withGoogle(() => (++n === 1 ? new Response(null, { status: 503 }) : new Response(JPEG, { headers: { "content-type": "image/jpeg" } })));
  const res = await ask("0000bbbb");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), JPEG);
  assert.equal(calls.thumb, 2);
  assert.equal(store.size, 1, "success is cached");
});

test("photo route: a permanent failure is still cached as 404", async () => {
  const { store } = withGoogle(() => new Response("<html>", { headers: { "content-type": "text/html" } }));
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
    return new Response(JSON.stringify({ error: { status: "NOT_FOUND" } }), { status: 404 });
  }) as typeof fetch;
  const res = await ask("0000cccc");
  assert.equal(res.status, 404);
  assert.match(res.headers.get("cache-control") ?? "", /max-age=300/);
  assert.equal(store.size, 1);
});
