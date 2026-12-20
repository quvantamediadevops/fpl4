import "server-only";

export interface SheetsConfig {
  spreadsheetId: string;
  /** Tab title. Optional when sheetGid is set (the GID is authoritative). */
  sheetName: string | null;
  /** Numeric tab id from the sheet URL (#gid=...). Survives tab renames. */
  sheetGid: number | null;
  clientEmail: string;
  privateKey: string;
  /** Column letters. */
  columns: { name: string; photo: string; role: string };
  cacheSeconds: number;
}

const COLUMN = /^[A-Z]{1,3}$/;

function column(value: string | undefined, fallback: string): string {
  const v = (value ?? "").trim().toUpperCase();
  return COLUMN.test(v) ? v : fallback;
}

/** The Google service account (shared by every sheet and by the photo proxy). */
export function getGoogleCredentials(): { clientEmail: string; privateKey: string } | null {
  const clientEmail = process.env.GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL?.trim();
  const privateKey = process.env.GOOGLE_SHEETS_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  return clientEmail && privateKey ? { clientEmail, privateKey } : null;
}

function cacheSeconds(): number {
  const seconds = Number.parseInt(process.env.GOOGLE_SHEETS_CACHE_SECONDS ?? "", 10);
  return Number.isFinite(seconds) && seconds >= 30 ? seconds : 300;
}

/** Reads configuration at call time (Workers populate process.env per request). */
export function getSheetsConfig(): SheetsConfig | null {
  const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim();
  const sheetName = process.env.GOOGLE_SHEETS_SHEET_NAME?.trim() || null;
  const gidRaw = process.env.GOOGLE_SHEETS_SHEET_GID?.trim();
  const sheetGid = gidRaw && /^\d+$/.test(gidRaw) ? Number(gidRaw) : null;
  const credentials = getGoogleCredentials();

  if (!spreadsheetId || (!sheetName && sheetGid === null) || !credentials) return null;

  return {
    spreadsheetId,
    sheetName,
    sheetGid,
    ...credentials,
    columns: {
      name: column(process.env.GOOGLE_SHEETS_NAME_COLUMN, "B"),
      photo: column(process.env.GOOGLE_SHEETS_PHOTO_COLUMN, "D"),
      role: column(process.env.GOOGLE_SHEETS_ROLE_COLUMN, "E"),
    },
    cacheSeconds: cacheSeconds(),
  };
}

/** Which spreadsheet tab to read. */
export type SheetLocation = Pick<SheetsConfig, "spreadsheetId" | "sheetGid" | "sheetName">;

export interface VictoryCupSheetsConfig extends SheetLocation {
  clientEmail: string;
  privateKey: string;
  /** Header row, optional last row, and the columns searched for the player headers. */
  range: { first: number; last: number | null; from: string; to: string };
  cacheSeconds: number;
}

/**
 * VICTORY_CUP_GOOGLE_SHEET_RANGE: `[Tab!]A1:Z[last row]` — the area searched for the player columns.
 * Its first row is the header row. Default A1:Z.
 */
export function parseVictoryCupRange(raw: string | undefined): { tab: string | null; first: number; last: number | null; from: string; to: string } | null {
  const value = (raw ?? "").trim() || "A1:Z";
  const m = value.match(/^(?:(?:'((?:[^']|'')+)'|([^!']+))!)?([A-Za-z]{1,2})(\d*):([A-Za-z]{1,2})(\d*)$/);
  if (!m) return null;
  const [, quoted, plain, c1, r1, c2, r2] = m;
  const from = c1!.toUpperCase();
  const to = c2!.toUpperCase();
  const first = r1 ? Number(r1) : 1;
  const last = r2 ? Number(r2) : null;
  const wide = (c: string) => c.length * 100 + c.charCodeAt(c.length - 1);
  if (wide(to) < wide(from) || first < 1 || (last !== null && last <= first)) return null;
  return { tab: quoted ? quoted.replace(/''/g, "'") : plain?.trim() || null, first, last, from, to };
}

/**
 * Victory Cup – Season 2 player database (a separate spreadsheet; never the FPL registrations).
 * Uses the same service account. null until VICTORY_CUP_GOOGLE_SHEET_ID and a tab (GID, or a tab in the range) are set.
 */
export function getVictoryCupSheetsConfig(): VictoryCupSheetsConfig | null {
  const spreadsheetId = process.env.VICTORY_CUP_GOOGLE_SHEET_ID?.trim();
  const gidRaw = process.env.VICTORY_CUP_GOOGLE_SHEET_GID?.trim();
  const sheetGid = gidRaw && /^\d+$/.test(gidRaw) ? Number(gidRaw) : null;
  const range = parseVictoryCupRange(process.env.VICTORY_CUP_GOOGLE_SHEET_RANGE);
  const credentials = getGoogleCredentials();

  if (!spreadsheetId || !credentials) return null;
  if (!range) {
    console.error("[victory-cup] VICTORY_CUP_GOOGLE_SHEET_RANGE must look like A1:Z or Players!A1:E105");
    return null;
  }
  if (sheetGid === null && !range.tab) return null;
  return {
    spreadsheetId,
    sheetName: range.tab,
    sheetGid,
    ...credentials,
    range: { first: range.first, last: range.last, from: range.from, to: range.to },
    cacheSeconds: cacheSeconds(),
  };
}
