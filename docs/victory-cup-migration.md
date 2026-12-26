# Victory Cup — production database migration and reset plan

Status: **prepared, not executed.** Nothing in production has been changed. Every production step below needs the owner's explicit approval, in this order.

## 1. Target (and only target)

| | |
|---|---|
| Cloudflare account | the account that owns Worker `fpl4` (step 0 checks it; the id is kept out of this public repository) |
| D1 database | `fpl-auction` — id `fb26bb44-2d84-4bb4-a200-9cca835618dd` — binding `AUCTION_DB` |
| Worker | `fpl4` → https://cricket.deeptiranjan.com (Git-connected: **a push to `main` deploys**) |
| Not touched | every other D1 database; the KV page cache `NEXT_INC_CACHE_KV`; the Google Sheets (read-only); Drive photos; DNS; player photo and logo files in `public/` |

The database name stays `fpl-auction` and the live-room name stays `fpl-season-4`: renaming either would mean a new database or a new Durable Object, which is not needed. Only the data changes.

## 2. What production holds today

Read from the public, read-only state endpoint (`/api/auction/state`) on 26 Dec 2026:

- Previous tournament's auction (FPL Season 4), status **COMPLETED**, version 275
- 8 teams × 11 players, **88 players, all SOLD**, ₹31,950 spent of ₹32,000; 8 icons
- Rules ₹4,000 per team, 11 per team, ₹100–₹3,000

The exact row count of every table (including reversed sales, corrections and audit events, which the public endpoint does not show) is recorded by step 0 and must be reviewed before approving steps 1–3.

## 3. Sequence

### Step 0 — verified backup (read-only; safe to run now)
Double-click `fpl-release-5-vc-backup.command` in the project folder (git-ignored; runs on the Mac, where wrangler is signed in). It changes nothing. It stops at the first failed check:

1. the signed-in Cloudflare account is the right one; `fpl-auction` is `fb26bb44…` and matches `wrangler.jsonc` (worker `fpl4`, `keep_vars`)
2. applied migrations are exactly 0001–0003, pending is exactly `0004_victory_cup.sql`
3. secrets present (names only): `AUCTION_ADMINS`, `AUCTION_SESSION_SECRET`, `AUCTION_SUPER_ADMINS`, `GOOGLE_SHEETS_PRIVATE_KEY`
4. live row count of all 11 tables; settings; sold/reversed sales; role spellings (must all be mappable); `PRAGMA foreign_key_check`
5. D1 Time Travel bookmark (restore point)
6. full export to `~/fpl-before-victory-cup-<time>.sql` (outside the repository, mode 600), SHA-256, every table's definition present, **row counts in the file equal the live counts**
7. restore test: the file is imported into a temporary local database on the Mac and every table's row count must match production again

Output: `.wrangler/release/vc-step0-<time>.summary` (names and counts only) and a full log next to it.

### Step 1 — apply migration 0004 (needs approval)
```bash
npx wrangler d1 migrations apply AUCTION_DB --remote
```
- **Non-destructive.** Every row is kept; the only value that changes is the role spelling `ALL ROUNDER` → `ALL-ROUNDER`. Adds the bid-ladder and bidding-round columns to `auction_settings` (tournament marker defaults to `fpl-season-4`), rebuilds `auction_players` / `auction_sales` / `auction_corrections` with their indexes and triggers, adds `auction_bids`, a database-level quota/budget check on new sales and a unique icon name.
- **Atomic.** Wrangler applies a migration as one unit; if any statement fails it is rolled back and not recorded. Rehearsed locally: on FPL-shaped data it applies with every row identical and `foreign_key_check` clean; with a forced failure in its last statement the database was left exactly as before.
- Verify: `migrations list --remote` shows nothing pending; row counts equal the step-0 summary.
- The old Worker keeps serving during the few minutes until step 2. Do not use its control room in that window.

### Step 2 — deploy the Victory Cup code (needs approval)
Push the reviewed commit to `main` (Workers Builds deploys it), or `npm run deploy`. Never before step 1: the new code needs the new columns.

Verify: the site shows Victory Cup; `/auction/admin` shows the "previous tournament's auction" banner and offers neither Load nor Start while that auction is COMPLETED; the broadcast screens show "AUCTION STARTS SHORTLY".

### Step 3 — HARD RESET in the control room (needs approval; destructive)
A super admin: `/auction/admin` → Danger Zone → Hard reset auction → tick → type `RESET VICTORY CUP AUCTION`.

Before deleting anything the app writes its own backup (`auction-backup/2`, including bids) to the auction server's private storage and verifies it (SHA-256 + row counts); if that fails nothing is deleted. Then, in one transaction:

| Table | Effect |
|---|---|
| `auction_sales` | **all rows deleted** (88 live sales + any reversed ones) |
| `auction_corrections` | **all rows deleted** |
| `auction_events` | **all rows deleted** (FPL auction history) |
| `auction_bids` | all rows deleted (empty) |
| `auction_players` | kept; all 88 return to AVAILABLE |
| `auction_settings` | status NOT_STARTED, current player and bidding round cleared |
| `auction_teams`, `auction_icons`, admin accounts, sessions, migrations | kept |
| `auction_admin_audit` | the reset is recorded (STARTED / COMPLETED); never cleared |

Afterwards the banner says the old auction has been cleared. **Start auction** stays disabled, and the server refuses it, until step 4 has loaded the Victory Cup pool, so the old teams and players can never be auctioned by mistake.

### Step 4 — Load Victory Cup pool (super admin)
Refused unless the auction is NOT_STARTED with no sales and no bids, the Victory Cup sheet has exactly 104 players and there are 8 teams with one icon each. In one transaction:

| Table | Effect |
|---|---|
| `auction_icons` | 8 FPL icons replaced by the 8 Victory Cup icons |
| `auction_players` | 88 FPL players replaced by the **104** Victory Cup players (base price ₹100) |
| `auction_teams` | 8 FPL teams replaced by the 8 Victory Cup teams (₹4,500 each) |
| `auction_settings` | tournament `victory-cup-season-2`; ₹4,500; 13 per team; ₹100 base; max ₹4,500; +₹50 to ₹500, then +₹100 |
| `auction_events` | one `POOL_LOADED` event |

Verify: control room shows 104 auction players, 8 icons, 112 squad places, every team ₹4,500 and 0/13; nothing sold.

### Step 5 — on the day
**Start auction** (super admin). Do not start before the auction day.

## 4. Rollback

| Situation | Action |
|---|---|
| Step 1 failed | nothing to do: the migration rolled back by itself |
| After step 1, before step 2 | `npx wrangler d1 time-travel restore fpl-auction --bookmark=<step-0 bookmark>` (restores the database exactly; also removes the 0004 record) |
| After step 2 | first redeploy the previous code (Cloudflare dashboard → fpl4 → Deployments → roll back, or revert on `main`), then restore the bookmark as above |
| After step 3 or 4 | restore the step-0 bookmark (whole database back to the FPL state), or recover single tables from the in-app backup / the step-0 SQL file |
| Time Travel window passed (7 days on Workers Free, 30 on Paid) | import the step-0 SQL file into a new D1 database (`wrangler d1 execute <new> --remote --file=<backup.sql>`) and point `AUCTION_DB` at it |

A Time Travel restore overwrites the whole database and prints a bookmark that undoes it.

## 5. Settings to confirm before step 3

- `AUCTION_SUPER_ADMINS` (Worker secret) lists the organiser's admin name: loading the pool, starting, corrections and the hard reset are super-admin only. Auctioneers only run bidding.
- The Victory Cup sheet variables (`VICTORY_CUP_GOOGLE_SHEET_ID`, `VICTORY_CUP_GOOGLE_SHEET_GID`) are set on `fpl4` (the live `/player-presentation` already shows the 104 players from it).
- No new secrets are needed.

## 6. Schema mapping (requested model → this system)

| Requested | Implemented as |
|---|---|
| tournaments | `auction_settings.tournament` + `src/config/victory-cup.ts` (one tournament per database) |
| teams | `auction_teams` (+ owner, co-owner and logo in `src/config/tournament.ts`) |
| players | Victory Cup Google Sheet (master data) → `auction_players` (auction pool) |
| icon_assignments | `auction_icons` (one per team, unique name) |
| auction_sessions | `auction_settings` (status, version, current player, bidding round) |
| auction_players | `auction_players` (status, winning team, price) |
| bids | `auction_bids` (new) |
| purchases | `auction_sales` (with lot id and auction sequence) |
| auction_history | `auction_events` + `auction_corrections` |
| admin_users | `AUCTION_ADMINS` / `AUCTION_SUPER_ADMINS` secrets (PBKDF2 hashes), `admin_sessions`, `admin_login_attempts` |
| audit_logs | `auction_events` (every command, with admin), `auction_admin_audit` (resets) |
