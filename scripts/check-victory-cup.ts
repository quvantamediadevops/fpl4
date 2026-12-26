/**
 * Validates the Victory Cup – Season 2 player data before the presentation is used.
 *   npm run check:victory-cup              (reads the Victory Cup sheet from .env.local)
 *   npm run check:victory-cup -- --fixture (checks the local test placeholders instead)
 * Reads only the five Victory Cup columns (serial, name, photo, role, team). Prints counts and problems only;
 * no names, photos or other player details are printed.
 */
import { getSheetsConfig, getVictoryCupSheetsConfig } from "@/lib/env";
import { parsePhotoSource, photoIdentity } from "@/lib/google-drive";
import { SheetsError, fetchPublicColumns, fetchVictoryCupColumns } from "@/lib/google-sheets";
import { normalizeName } from "@/lib/utils";
import { buildVictoryDataset, validateVictoryDataset, victoryTestFixture, VICTORY_ROLES, type VictoryDataset } from "@/lib/victory-cup-data";
import { victoryCup } from "@/config/victory-cup";

const fixture = process.argv.includes("--fixture");
const fail = (msg: string): never => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};
const why = (e: unknown) => (e instanceof SheetsError ? `${e.code}${e.status ? ` (${e.status})` : ""}: ${e.message}` : String(e));

let data: VictoryDataset;
const fplPhotoIds = new Set<string>();
const fplNames = new Set<string>();

if (fixture) {
  data = victoryTestFixture(victoryCup.totalPlayers);
  console.log(`Source: local test placeholders (${data.players.length})`);
} else {
  const config = getVictoryCupSheetsConfig();
  if (!config) {
    fail(
      "Victory Cup sheet not configured. Set VICTORY_CUP_GOOGLE_SHEET_ID and VICTORY_CUP_GOOGLE_SHEET_GID " +
        "(optional VICTORY_CUP_GOOGLE_SHEET_RANGE, default A1:Z), plus the existing " +
        "GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL / GOOGLE_SHEETS_PRIVATE_KEY. Or a malformed VICTORY_CUP_GOOGLE_SHEET_RANGE.",
    );
  }
  const vc = config!;
  const fpl = getSheetsConfig();
  if (fpl && fpl.spreadsheetId === vc.spreadsheetId && (fpl.sheetGid ?? fpl.sheetName) === (vc.sheetGid ?? vc.sheetName)) {
    fail("The Victory Cup settings point at the FPL Season 4 registration tab. Use the Victory Cup player sheet.");
  }
  try {
    const cols = await fetchVictoryCupColumns(vc);
    console.log(`Source: Victory Cup sheet, tab "${cols.map.tab}", headers in row ${cols.map.headerRow}`);
    for (const f of ["serial", "name", "photo", "role", "team"] as const) {
      const c = cols.map.columns[f];
      console.log(`  ${f.padEnd(6)} → ${c ? `column ${c.column} ("${c.header}")` : "not in the sheet"}`);
    }
    data = buildVictoryDataset(cols);
  } catch (e) {
    data = fail(`Could not read the Victory Cup sheet — ${why(e)}`);
  }
  if (fpl) {
    try {
      const cols = await fetchPublicColumns(fpl);
      for (const raw of cols.photos) {
        const id = photoIdentity(raw.trim() ? parsePhotoSource(raw.trim()) : null);
        if (id) fplPhotoIds.add(id);
      }
      for (const raw of cols.names) {
        const n = normalizeName(raw);
        if (n) fplNames.add(n.toLowerCase());
      }
    } catch (e) {
      console.warn(`! FPL registrations could not be read for the reuse check — ${why(e)}`);
    }
  }
}

const { stats } = data;
console.log(`Players: ${stats.total} (expected ${victoryCup.totalPlayers})`);
console.log(`Roles: ${VICTORY_ROLES.map((r) => `${r} ${stats.byRole[r]}`).join(" · ")} · not listed ${stats.noRole}`);
console.log(`Photos: ${stats.withPhoto} with a photo, ${stats.total - stats.withPhoto} placeholders`);
console.log(`Teams: ${stats.teams.length ? `${stats.teams.length} (${stats.teams.join(", ")})` : "no team assignments"} (expected up to ${victoryCup.totalTeams})`);

const report = validateVictoryDataset(data, { expectedPlayers: victoryCup.totalPlayers, maxTeams: victoryCup.totalTeams, fplPhotoIds, fplNames });
for (const w of report.warnings) console.log(`! ${w}`);
for (const e of report.errors) console.error(`✗ ${e}`);
if (report.errors.length) process.exit(1);
console.log(`✓ Victory Cup player data is valid: ${stats.total} unique players.`);
