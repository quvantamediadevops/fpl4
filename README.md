# Victory Cup – Cricket Tournament · Season 2

Official tournament website and player auction system for VICTORY CUP · Season 2. Next.js 16.4.6 (App Router, React Server Components), Tailwind CSS 4, Motion for React, deployed to **Cloudflare Workers** with the OpenNext adapter. Player data comes straight from the Victory Cup registration Google Sheet (section 9).

> Sections 1–6 document the original registration-sheet pipeline (`GOOGLE_SHEETS_*`, `/api/photos`) from Season 4 of the previous tournament. No page uses it since the Victory Cup migration; the public player pages, the player introduction and the auction pool all read the Victory Cup sheet. Production migration and rollback: [`docs/victory-cup-migration.md`](docs/victory-cup-migration.md).

## What is public — and what never leaves the server

Only three columns are ever requested from Google, in a single `batchGet` call:

| Column | Header | Used for |
|---|---|---|
| B | PLAYER NAME | Name |
| D | PLAYER PHOTO | Photo (proxied, URL never sent to browsers) |
| E | PLAYER TYPE | Role |

Timestamp, mobile number, registration and payment columns are **never requested**, so they cannot leak through HTML, JSON, metadata or logs.

Extra safeguards:

- The header cells of B, D and E are checked on every refresh (`name`, `photo`, `type/role`). If someone inserts a column and different data moves into B/D/E, the site **fails closed** and shows "temporarily unavailable" instead of publishing the wrong column.
- Browsers never see Drive links. Photos load from `/api/photos/<key>`, which serves only files referenced in column D for a known player, only if Google returns an actual image (never SVG, HTML or documents).
- Logs contain error codes and counts only. They never include names, numbers or credentials.

## Architecture

```
Browser ──► Cloudflare Worker (OpenNext)
              ├─ Server Components render pages from one cached dataset
              ├─ unstable_cache ──► KV namespace (shared across all isolates)
              │      └─ on expiry: 1 × Sheets batchGet (B, D, E only)
              └─ /api/photos/[key] ──► Google Drive thumbnail ──► Cloudflare edge cache
```

- **Why Workers and not static Pages:** the service-account key must stay server-side and data must refresh without rebuilding. OpenNext on Workers is Cloudflare's supported way to run Next.js server features.
- **Auth** uses Web Crypto (RS256 JWT), not `googleapis`, so it runs natively on Workers with no Node-only APIs.
- **One fetch per interval:** all pages share one normalised dataset, cached in KV for `GOOGLE_SHEETS_CACHE_SECONDS`. If Google fails, the last good copy is served. With no copy available, a friendly error appears. Sample data is never shown.
- **Search, filters and pagination** run client-side over the public list (name, role, number, photo path). There are no extra requests, and the URL stays shareable (`/players?role=bowler&q=das&page=2`).

## 1. Google Sheets setup

1. **Spreadsheet ID**: open the sheet. The URL is `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`.
2. **Tab (GID)**: open the tab; the URL ends in `#gid=<number>`. Set `GOOGLE_SHEETS_SHEET_GID` to that number. The site looks up the tab name from it on every refresh, so renaming the tab never breaks anything. (`GOOGLE_SHEETS_SHEET_NAME` still works as an alternative.)
3. **Google Cloud project**: go to https://console.cloud.google.com and create a project (e.g. `fpl-website`).
4. **Enable APIs**: under APIs & Services → Library, enable **Google Sheets API** and **Google Drive API** (Drive is for photos).
5. **Service account**: under IAM & Admin → Service Accounts → Create. No roles are needed. Open it → Keys → Add key → JSON, and download the file.
6. **Share the sheet** with the service account's `client_email` as **Viewer** (Share → paste the email → Viewer, and untick "Notify").
7. Put `client_email` and `private_key` from the JSON into your env file (see section 4).
8. **Test** (prints counts and header names only, no player data):

   ```bash
   npm run check:sheets
   ```

Do **not** make the sheet public. The service account is enough.

## 2. Player photos (Google Drive)

Photos are **off** (`PLAYER_PHOTOS=off`): every player shows an initials avatar and the photo proxy makes no Google calls. Turn them on only after `npm run check:photos` passes.

### How it works

```
browser ──► /api/photos/<player key>?w=240|480|960      (Worker)
              ├─ only keys of registered players; Drive IDs/URLs never reach the browser
              ├─ Cloudflare edge cache (7 days; misses 1–60 min) shared by all Worker instances
              ├─ one in-flight Google fetch per photo+size (concurrent requests share it)
              └─ Drive API with the service account (drive.readonly):
                   files.get metadata ─► Drive's resized rendition (JPEG/PNG, also for HEIC)
                                     └─► original file, only if JPEG/PNG/WebP and ≤ 8 MB
                   bytes are verified as JPEG/PNG/WebP before being served
```

Failures (API disabled, folder not shared, deleted file, not an image, unsupported format) return 404 → the initials avatar; the reason is logged server-side as `[photos] <key> unavailable: <reason>`. Nothing is made public and no public Drive endpoints are used.

### What the Form owner must do (their Google account)

1. Open Google Drive → the Form's upload folder → the **`PLAYER PHOTO (File responses)`** subfolder (only this one — never the payment screenshot folder).
2. Share → add the service-account address (`GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL` in `.env.local`) → **Viewer** → untick "Notify people" → Share.
   Do **not** change General access; the folder stays private.

### What you must do (your Google Cloud project `deeptiranjan-wp`)

3. Google Cloud console → APIs & Services → Library → **Google Drive API** → **Enable**.

### Activate

4. Run `npm run check:photos`. It reports, by sheet row, which photos the service account can read and why others cannot (API disabled / not shared / not an image), then test-downloads one resized photo. Proceed when it ends with `✓ All 89/89 player photos readable`.
5. Set `PLAYER_PHOTOS` to `on` in `wrangler.jsonc` (production) and `.env.local` / `.dev.vars` (local).
6. Redeploy (`npm run deploy`). Photos appear immediately; each size is fetched from Google once and then served from the edge cache.

New registrations' photos work automatically as long as they land in the shared folder (Google Forms keeps using the same folder).

## 3. Run locally

Requires Node.js 22+.

```bash
npm install
cp .env.example .env.local      # fill in the values
npm run dev                     # http://localhost:3000
```

Quality checks:

```bash
npm run typecheck   # generates route types first
npm run lint
npm run build
npm run preview                 # builds the Worker and runs it locally in workerd
```

`npm run preview` reads secrets from `.dev.vars` (same keys as `.env.example`).

## 4. Environment variables

| Variable | Required | Notes |
|---|---|---|
| `GOOGLE_SHEETS_SPREADSHEET_ID` | yes | From the sheet URL |
| `GOOGLE_SHEETS_SHEET_GID` | yes* | Tab id from `#gid=` in the URL (set as a var in `wrangler.jsonc`) |
| `GOOGLE_SHEETS_SHEET_NAME` | no* | Exact tab name, only if no GID is set |
| `GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL` | yes | `client_email` from the JSON key |
| `GOOGLE_SHEETS_PRIVATE_KEY` | yes | `private_key` from the JSON key, with `\n` sequences, in double quotes |
| `GOOGLE_SHEETS_CACHE_SECONDS` | no | Refresh interval, default `300`, minimum `30` |
| `GOOGLE_SHEETS_NAME_COLUMN` / `_PHOTO_COLUMN` / `_ROLE_COLUMN` | no | Defaults `B` / `D` / `E` |
| `NEXT_PUBLIC_SITE_URL` | yes in production | e.g. `https://fpl.example.com` — Open Graph share-preview URLs (set at **build** time) |

Never commit `.env.local`, `.dev.vars` or the JSON key. They are git-ignored.

## 5. Updating player information

Edit the Google Sheet. The website follows it automatically:

- **New registrations** appear after the cache interval (default 5 minutes).
- **Fixing a name or role**: edit the cell. The profile URL stays the same, because the ID comes from the photo upload, not the name.
- **Roles** accepted (any case, spaces or hyphens): `BATSMAN`, `BOWLER`, `ALL ROUNDER` / `ALL-ROUNDER` / `ALLROUNDER`. Anything else is shown as "Role pending". It counts toward the total but not toward any role count, until corrected.
- **Rows without a name** are skipped. Empty rows are ignored.
- **Duplicates:** rows with the same name *and* the same photo are merged. Two rows that share only a name are kept, because two people can share a name. Delete a genuine double submission in the sheet.
- **Player numbers** (`#001`…) are generated by the website in sheet order. Deleting an earlier row renumbers later players.

### Teams, fixtures, results and tournament information

These pages read from `src/config/tournament.ts` (teams, owners, co-owners, icon players, logos). Each page shows an empty state until you add official entries there, then redeploy. The shapes are typed in `src/types/tournament.ts`. Team logos go in `public/victory-cup/teams/`; a team without a logo shows its monogram.

## 6. How automatic refresh works

Implemented in `src/lib/player-cache.ts`:

```
request ──► memory (per Worker isolate) ──► Cloudflare KV (shared) ──► Google Sheets
```

1. **Fresh for `GOOGLE_SHEETS_CACHE_SECONDS`** (default 300). Every page, profile and photo request reuses the same cached dataset — no per-visitor Google calls.
2. **Stale-while-revalidate:** after expiry the cached copy is served instantly and exactly one background refresh runs (single-flight per isolate + a short KV lock across isolates).
3. **Stale-if-error:** if Google returns 429, 5xx or is unreachable, the last good copy (kept 7 days in KV) keeps being served and refreshes pause for `Retry-After` (or 60 s for 429, 20 s otherwise) across all isolates.
4. **Retries:** only 429 / 5xx / network errors, max 3 attempts, `Retry-After` honoured, otherwise exponential backoff with jitter, within an 8 s budget. 400/401/403/404 are never retried.
5. **Two Google calls per refresh at most:** one `batchGet` for columns B, D, E, plus the GID→tab lookup, which is cached for 6 hours.
6. **Visitors only see an error** ("Players are temporarily unavailable") when no cached copy exists at all; details stay in server logs.

The cache key includes the spreadsheet ID and tab GID, so changing either starts a fresh cache — data from an old tab is never served.

**If the registration tab is replaced** (e.g. a new "Form Responses" tab), its GID changes: update `GOOGLE_SHEETS_SHEET_GID` in `.env.local`, `.dev.vars` and `wrangler.jsonc`, then run `npm run check:sheets`.

## 7. Deploy to Cloudflare (Workers)

**Platform: Cloudflare Workers via the OpenNext adapter.** Cloudflare Pages static export is not suitable: player data, the photo proxy and the private service-account key all need server-side code on every request. Cloudflare's own guidance hosts full-stack Next.js on Workers.

Requires Node.js 22.9+.

### One-time setup (your machine)

```bash
npx wrangler login                                   # opens the browser; no token needed
npx wrangler kv namespace create NEXT_INC_CACHE_KV   # copy the printed id
```

Paste the id into `wrangler.jsonc` → the `NEXT_INC_CACHE_KV` entry's `id`. Create it **once**; reuse the same id afterwards. Configured: `001f67ffce054773abfd1ce0c77862a3`. Keep local development on simulated KV (no `"remote": true`) so tests never write to the production cache.

The production Worker is **`fpl4`** (serves `cricket.deeptiranjan.com`). On `fpl4` the Google Sheets values are set as runtime variables in the dashboard and are kept on every deploy by `"keep_vars": true`; do not also add them as secrets with the same names. For a new Worker, set them as secrets (each command prompts for the value; nothing is stored in files or shell history):

```bash
npx wrangler secret put GOOGLE_SHEETS_SPREADSHEET_ID
npx wrangler secret put GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL
npx wrangler secret put GOOGLE_SHEETS_PRIVATE_KEY      # paste private_key from the JSON key
```

`GOOGLE_SHEETS_SHEET_GID` and `GOOGLE_SHEETS_CACHE_SECONDS` are plain vars already set in `wrangler.jsonc`.

Production URL (build-time, not secret). Create `.env.production`:

```
NEXT_PUBLIC_SITE_URL=https://cricket.deeptiranjan.com
```

(the production custom domain). Do not put it in `.env.local` — that file overrides `.env.production` during deploy builds.

### Preview locally in the real Workers runtime

```bash
npm run preview          # builds, then serves on http://localhost:8787 using .dev.vars
```

### Deploy

```bash
npm run deploy           # check:deploy guard → opennextjs-cloudflare build → deploy
```

`check:deploy` refuses to continue if the Worker name is not `fpl4`, the KV or auction D1 id is a placeholder, or the site URL is missing/localhost.

### Git-connected builds (Workers Builds) — optional

Production is Git-connected: Worker **`fpl4`** ← `quvantamediadevops/fpl4`, branch `main`. The `name` in `wrangler.jsonc` must stay `fpl4`, or builds will not deploy to it. Settings:

| Setting | Value |
|---|---|
| Build command | `npx opennextjs-cloudflare build` |
| Deploy command | `npx opennextjs-cloudflare deploy` |
| Non-production branch deploy command | `npx wrangler preview` (see Worker Previews below) |
| Build variable | `NEXT_PUBLIC_SITE_URL` = production URL |
| Runtime variables / secrets | Google Sheets and Victory Cup sheet values (dashboard), `AUCTION_ADMINS`, `AUCTION_SESSION_SECRET`, `AUCTION_SUPER_ADMINS` |

Before the first push: `git init`, then confirm `git status` does not list `.env.local`, `.dev.vars` or any `*.json` key file (all are git-ignored). **A push to `main` deploys.** Apply any new D1 migration to production first.

### Worker Previews (every branch except `main`)

Workers Builds deploys other branches with `npx wrangler preview`. A Preview gets its own URL and uses only the `previews` block in `wrangler.jsonc`, never the production settings:

| Production | Preview |
|---|---|
| D1 `fpl-auction` | D1 `fpl-auction-preview`, shared by all Previews |
| KV namespace bound as `NEXT_INC_CACHE_KV` | preview-only namespace `fpl4-preview-cache` |
| `AuctionRoom` Durable Object | a new, empty `AuctionRoom` for every Preview (automatic) |
| dashboard variables and secrets | the three plain variables in `previews.vars`; secrets only if added for Previews |

`check:deploy` fails if the `previews` block points at the production database or namespace. One-time setup:

```bash
CI=1 npx wrangler d1 create fpl-auction-preview --location apac   # CI=1: Wrangler does not edit wrangler.jsonc
CI=1 npx wrangler kv namespace create fpl4-preview-cache
# put both ids into previews in wrangler.jsonc and into wrangler.preview-migrations.jsonc, then:
npx wrangler d1 migrations apply PREVIEW_DB --remote --config wrangler.preview-migrations.jsonc
```

Apply every new migration to the Preview database with the last command as well. Secrets are never copied to Previews: without them a Preview shows the "being set up" pages and nobody can sign in to its control room. To test with data, add Preview-only values with `npx wrangler preview base-config secret put NAME` (typed at the prompt): the Google Sheets and Victory Cup sheet settings, and Preview-only `AUCTION_ADMINS`, `AUCTION_SESSION_SECRET` and `AUCTION_SUPER_ADMINS`. Preview URLs on workers.dev are public (sent with `noindex`); put them behind Cloudflare Access if needed. Remove one with `npx wrangler preview delete --name <branch>`.

### Limits and caching

- Worker size ≈ 1.4 MB gzipped (free plan limit 3 MB).
- KV: player data is written at most once per cache interval (≈ 288 writes/day at 300 s; free plan allows 1,000/day).
- `/_next/static/*` is served `immutable` for a year via `public/_headers`. Player photos are edge-cached for 7 days; unavailable photos for 5 minutes.

## 8. Player auction (physical auction system)

Routes: `/auction/admin` (control room, sign-in required) and three public, read-only broadcast screens: `/auction/player-presentation` (player on the block, recent purchases, icons, budgets), `/auction/team-squads` (all eight squads live) and `/auction/auction-summary` (totals, top buys, franchise spending). On a broadcast screen press **1**, **2**, **3** to switch screens and **F** for fullscreen; the screens share one live connection, so switching keeps fullscreen. `/auction/presenter`, `/auction/teams`, `/team-squads` and `/auction-summary` redirect to these screens. The pre-auction player introduction (shared with owners for the ICON list and team strategy) is at `/player-presentation`. All are `noindex, nofollow`.

**How it works**
- Teams bid in the room; the auctioneer records every bid in the control room. There is no online bidding.
- Cloudflare D1 (`AUCTION_DB`) is the permanent record. The `AuctionRoom` Durable Object runs every admin action one at a time and pushes live state to the screens over WebSockets. Budgets, squads and the next allowed bid are always computed on the server; the browser never decides them.
- Each bid and each sale is one D1 transaction that re-checks its own conditions. The database itself refuses a second live sale of a player, a bid that is not above the current one, a sale that would exceed a team's 13 slots or ₹4,500, a reused confirmation, and any rewrite or deletion of bids, sales or audit events (a bid can only be retracted, and a sale only reversed, once).
- Rules (`src/config/victory-cup.ts`, stored in `auction_settings` when the pool is loaded): 8 teams, ₹4,500 purse each, 13 auction players per team plus the pre-assigned icon (14 in total), 104 auction players. Base price ₹100. Bids rise +₹50 up to ₹500, then +₹100 (100, 150, … 500, 600, 700 …). The highest a team can bid is the largest ladder price ≤ `remaining − 100 × (slots left − 1)`, so every team can always fill its squad at the base price.
- Icon players come from `src/config/tournament.ts` (`icon`). They are pre-assigned to their team, cost nothing and never enter the auction pool.

**Roles** (names in the `AUCTION_ADMINS` secret; super admins also listed in `AUCTION_SUPER_ADMINS`)
- **Super admin:** load the pool, start, pause/resume, complete (or close early with a recorded reason), correct or undo sales, reopen unsold players, hard reset, plus everything an auctioneer can do.
- **Auctioneer:** select the player, record bids (and retract the last one), SOLD, UNSOLD, pause/resume, next/previous.
- **Public:** the broadcast screens and team pages, read-only, no sign-in.

**Migrations:** `0001_auction.sql` (schema), `0002_auction_corrections.sql` (corrections ledger), `0003_auction_reset.sql` (audited hard reset) and `0004_victory_cup.sql` (Victory Cup: bid ladder and bidding-round columns, the `auction_bids` table, four player roles including Wicket-Keeper, a database-level quota/budget check on every sale; existing rows are copied unchanged). Apply new migrations to production with `npx wrangler d1 migrations apply AUCTION_DB --remote` **before** pushing code that needs them. The Victory Cup cut-over is described step by step in [`docs/victory-cup-migration.md`](docs/victory-cup-migration.md).

Admin accounts: `node scripts/auction-admin.mjs <name> [<name> …]` prints each password once and the values for `npx wrangler secret put AUCTION_ADMINS --name fpl4` and (once) `AUCTION_SESSION_SECRET`.

**On the day**
1. A super admin signs in at `/auction/admin`, presses **Load Victory Cup pool** (copies the players from the Victory Cup sheet; refused unless there are exactly 8 × 13 = 104), checks the icons, then **Start auction**. Icons come from the team configuration and are never part of the pool.
2. Open `/auction/player-presentation` on the big screen and press **F** (fullscreen). Switch to the squads (**2**) or summary (**3**) at any time. Each team's live page is `/teams/<team>`.
3. Per player: select (the round opens at ₹100) → choose the bidding team → **Confirm bid** for each bid called in the room (the amount is always the next ladder step; teams that cannot afford it or have 13 players are blocked) → **SOLD** to the highest bidder at the highest bid, or **Unsold** if nobody bid. **Undo last bid** retracts only the latest bid. Unsold players can be selected again later for a second round.
   When a bid jumps (₹200 → ₹500), type it under **Manual bid** for the selected team and confirm it in the dialog. Any ladder step from the next bid up to the team's maximum is accepted (₹250, ₹500, ₹600, ₹1,000 …; ₹525 or ₹750 are not steps); budget, reserve, quota and undo work as for every bid, and the audit log marks it MANUAL. If another bid lands first, it is refused and nothing is recorded.
4. Mistakes after a sale (super admin): **Correct / Undo** under **Recent Sales** (or in **Auction History & Corrections**), with a mandatory reason. The original sale is reversed and a corrected sale recorded in one transaction; nothing is ever deleted.
5. **Complete** succeeds only when every team has 13 auction players. A super admin can close the auction early with a written reason, as long as no bids are pending on the current player. Then download the CSV or print the team report.

**Hard reset (super-admins only)** — clears all auction activity before the real auction.
- Control room → **Danger Zone** (bottom) → **Hard reset auction** → read stage 1 → tick the acknowledgement and type `RESET VICTORY CUP AUCTION` exactly → **Permanently reset auction**. The Danger Zone states which database it acts on (LOCAL PREVIEW or PRODUCTION).
- What happens: every other admin action is refused while it runs; a full backup of the auction tables (including bids) is written to the auction server's private storage and verified (SHA-256 + row counts) — if that fails nothing is reset; then one D1 transaction deletes corrections, bids, sales and audit events, returns every player to AVAILABLE and the auction to NOT_STARTED. Teams, owners, logos, icons, the player pool, rules, admin accounts, sessions and migrations are kept. All screens update live.
- A database that still holds the previous tournament's data is shown as such: the broadcast screens wait until the Victory Cup pool is loaded, **Load Victory Cup pool** is offered once a hard reset has cleared the old auction, and **Start auction** is refused until that pool is loaded.
- Every attempt is recorded in `auction_admin_audit` (STARTED / COMPLETED / FAILED, admin, time, database, backup id) and that record is never cleared.
- Recovery: the success screen links the backup (JSON, super-admin only, `/api/auction/admin/reset-backups/<id>`). In production, D1 Time Travel can also restore the whole database to the moment before the reset: `npx wrangler d1 time-travel restore fpl-auction --timestamp=<backup time>` (this overwrites the database; check `npx wrangler d1 time-travel info fpl-auction --timestamp=…` first).
- The reset is never run automatically (not by deploys or migrations). Local tests: `scripts/auction-reset-smoke.mjs` (refuses non-local URLs).

**Local development**
- The auction needs the Workers runtime: its Durable Object and live channel are in `worker.ts`, which `next dev` does not load. Under `npm run dev` the auction pages show a notice instead.
- Run `npm run auction:local`. It applies the migration to the local D1 database (`.wrangler/state`, never `--remote`), builds, and starts the preview at http://localhost:8787 (`/auction/admin`, `/player-presentation`, `/team-squads`, `/auction-summary`).
- Local accounts: `npm run auction:local-admin -- <name> --super` asks for a password you choose (typed twice, never shown), stores only its hash in `.dev.vars` (gitignored, local preview only) and keeps the other local accounts; leave out `--super` for an auctioneer. Restart the local preview afterwards. The local preview never sees the production accounts (the `AUCTION_ADMINS` Worker secret), so local and production passwords are independent.

**Tests**
- The test scripts compile TypeScript with the project's own `typescript` package (`scripts/lib/ts-resolve.mjs`), so they need no Node TypeScript flag and run on Node.js 22, 24 and 26. Don't add `--experimental-transform-types`: Node 26 removed it (`node: bad option`).
- `npm run test:auction`: rule tests (configuration, bid ladder, manual bids, budget reserve, quotas, sales, corrections, reset).
- `node scripts/auction-smoke.mjs`: bidding (ladder and manual), sales, unsold, re-auction, permissions and races against a local preview only (refuses non-local URLs); `AUCTION_FULL=1` runs a complete 104-player auction. Needs a freshly migrated local database (`npx wrangler d1 migrations apply AUCTION_DB --local`) and `VICTORY_CUP_TEST_FIXTURE=104` in `.dev.vars`.

## 9. Victory Cup – Season 2 player introduction

`/player-presentation` is the full-screen player introduction for VICTORY CUP · SEASON 2 · FERTILIZER: the black-and-gold stadium artwork (`public/victory-cup/stadium.svg`, generated by `scripts/generate-victory-stadium.py`; also behind the live auction presenter), crest, arched gold photo frame, player list, search, keyboard and fullscreen. It shows only name, photo, role and team (when assigned). No prices, budgets or auction state. The live auction (section 8) uses the same player list.

**Player data** comes only from the Victory Cup sheet ("VICTORY CUP SESEON ~2 (Responses)", tab "Form Responses 1"), read server-side with the existing service account. It never falls back to the FPL registrations, and it has its own cache (`vc:s2:players`). Columns are found **by their header text**, not by position:

| Field | Header looks like | Required | In the current sheet |
|---|---|---|---|
| Player name | `Player Name`, `Name` | yes | B "PLAYER NAME" |
| Role | `Player Role`, `Role`, `Player Type` | yes | E "PLAYER TYPE" |
| Photo | `Photo`, `Picture`, `Image`, `Drive` | no (initials otherwise) | C "PLAYER PHOTO" |
| Serial number | `Serial Number`, `S.No`, `Sl No`, `#` | no (sheet order otherwise) | — |
| Team | `Team`, `Team Name`, `Franchise`, `Squad` | no | — |

Columns whose header mentions a phone, e-mail, fee, payment, screenshot, UPI, transaction, address, Aadhaar, PAN, date of birth or age are never mapped or read. Roles: Batsman, Bowler, All-Rounder, Wicket-Keeper (WK, Keeper and Batter are accepted). Anything else is reported by the check below, never guessed.

Settings (`.env.local` for scripts, `.dev.vars` for the local preview, Worker `fpl4` variables in production):

| Variable | Value |
|---|---|
| `VICTORY_CUP_GOOGLE_SHEET_ID` | the long id between `/d/` and `/edit` in the sheet URL |
| `VICTORY_CUP_GOOGLE_SHEET_GID` | the number after `gid=` in the URL of the player tab |
| `VICTORY_CUP_GOOGLE_SHEET_RANGE` | optional; the area searched for headers, default `A1:Z` (header in row 1) |

The service-account email and private key are the existing `GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL` / `GOOGLE_SHEETS_PRIVATE_KEY`. Until the sheet is configured the page shows "Player list is being set up". Photos go through `/api/victory-cup/photos/<key>` with the same rules as FPL photos (`PLAYER_PHOTOS=on`, verified image bytes, no Drive ids in the page).

**Photo framing:** `src/config/victory-cup-photo-framing.ts` holds a reviewed position (and, for full-length shots, a moderate zoom of at most 1.7×) for each photo that needs one, keyed by the player's 8-character photo key. Every other photo uses the default framing. If a player's name or photo changes in the sheet, their key changes and they fall back to the default. Temporary Google errors are retried and never remembered as "no photo".

**Checks:** `npm run check:victory-cup` reads the sheet. It prints the column mapping and counts only: 104 unique players, roles, photos, teams (8 at most), serial numbers when present, no FPL Season 4 photo file reused, and settings that do not point at the FPL tab. `npm run test:victory-cup` runs the data-rule tests.

**Local testing without the sheet:** add `VICTORY_CUP_TEST_FIXTURE=104` to `.dev.vars`, run `npm run auction:local` and open http://localhost:8787/player-presentation. It shows 104 "Test Player" placeholders under a "LOCAL TEST DATA" badge, on localhost only. Never set it in production.

Keys: ← / → (or a clicker's PageUp / PageDown) previous / next, **F** fullscreen, **Esc** closes the list or search. `?p=<n>` opens player n.

## Search engines

The site is intentionally **not indexed**: every page sends `<meta name="robots" content="noindex, nofollow">` and every response (pages, API, photos, static files) sends `X-Robots-Tag: noindex, nofollow`. There is no sitemap, no canonical tags, no structured data and no Search Console verification. `robots.txt` allows crawling on purpose, so crawlers can read the noindex. Open Graph tags remain only for link previews when the URL is shared (e.g. WhatsApp). The site works normally for anyone with the link.

## Project structure

```
src/
  app/                     routes (players list lives in players/(directory) so profile 404s/redirects return real status codes)
    api/photos/[key]/      photo proxy
  components/{layout,home,players,teams,fixtures,results,ui}
  auction/                 auction rules, Durable Object (room.ts), pool, reset
  config/site.ts           brand, nav, page size
  config/tournament.ts     teams, owners, icons, fixtures, results, info
  config/victory-cup.ts    tournament identity and auction rules
  lib/env.ts               config parsing
  lib/google-auth.ts       Web Crypto service-account auth
  lib/google-sheets.ts     batchGet of B, D, E + header guard
  lib/google-drive.ts      Drive URL parsing
  lib/players.ts           normalisation, IDs, stats, caching
  types/                   strict interfaces
scripts/check-sheets.ts    connection test
```
