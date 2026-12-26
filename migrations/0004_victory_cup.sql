-- Victory Cup – Season 2: live bidding on a fixed increment ladder, the Wicket-Keeper role,
-- a tournament marker, and database-level quota, budget and icon guards.
--
-- NON-DESTRUCTIVE: every existing row is kept (copied unchanged; the only value that changes is
-- the role spelling 'ALL ROUNDER' -> 'ALL-ROUNDER'). Replacing the FPL Season 4 data is a
-- separate, audited step in the control room (HARD RESET with a verified backup, then "Load
-- Victory Cup pool"), run only after the owner approves it.
--
--  1. auction_settings: tournament marker, bid-ladder rules, and the lot (bidding round) on screen.
--  2. auction_players, auction_sales, auction_corrections are rebuilt. SQLite cannot change a
--     CHECK constraint in place, and a referenced table can only be replaced together with the
--     tables that reference it, so all three are copied aside, dropped child-first, recreated
--     and refilled parent-first (no foreign key is ever left dangling), then the copies are dropped.
--       players:     role accepts ALL-ROUNDER and WICKET-KEEPER; base price; created/updated times
--       sales:       lot id and auction sequence (lot number) of each sale
--       corrections: unchanged definition
--     All indexes and triggers of the three tables are recreated, plus a quota/budget guard on sales.
--  3. auction_bids: append-only bid ledger. A bid can be retracted once; it is never edited, and
--     rows are only deleted by an audited HARD RESET.
--  4. One team per icon player.
--
-- The migration runs as one transaction: it either applies completely or not at all.
-- Rollback: restore the backup taken just before it (docs/victory-cup-migration.md).

-- 1 ------------------------------------------------------------------------------------------
ALTER TABLE auction_settings ADD COLUMN tournament TEXT NOT NULL DEFAULT 'fpl-season-4';
ALTER TABLE auction_settings ADD COLUMN bid_increment_small INTEGER NOT NULL DEFAULT 50 CHECK (bid_increment_small > 0);
ALTER TABLE auction_settings ADD COLUMN bid_increment_large INTEGER NOT NULL DEFAULT 100 CHECK (bid_increment_large > 0);
ALTER TABLE auction_settings ADD COLUMN bid_increment_threshold INTEGER NOT NULL DEFAULT 500 CHECK (bid_increment_threshold > 0);
-- The lot is the bidding round of the player on screen: a new lot every time a player is selected.
ALTER TABLE auction_settings ADD COLUMN current_lot_id TEXT;
ALTER TABLE auction_settings ADD COLUMN lot_open INTEGER NOT NULL DEFAULT 0 CHECK (lot_open IN (0, 1));
ALTER TABLE auction_settings ADD COLUMN lot_number INTEGER NOT NULL DEFAULT 0 CHECK (lot_number >= 0);

-- 2 ------------------------------------------------------------------------------------------
-- Copies (plain tables, no constraints), in original row order.
CREATE TABLE vc_copy_players AS SELECT * FROM auction_players ORDER BY rowid;
CREATE TABLE vc_copy_sales AS SELECT * FROM auction_sales ORDER BY rowid;
CREATE TABLE vc_copy_corrections AS SELECT * FROM auction_corrections ORDER BY rowid;

-- Child tables first, so no row ever references a dropped table. (DROP TABLE fires no triggers.)
DROP TABLE auction_corrections;
DROP TABLE auction_sales;
DROP TABLE auction_players;

CREATE TABLE auction_players (
  player_id       TEXT    PRIMARY KEY,
  photo_key       TEXT    NOT NULL,
  name            TEXT    NOT NULL,
  role            TEXT    CHECK (role IN ('BATSMAN','BOWLER','ALL-ROUNDER','WICKET-KEEPER')),
  sheet_order     INTEGER NOT NULL,
  base_price      INTEGER NOT NULL DEFAULT 100 CHECK (base_price > 0 AND base_price = CAST(base_price AS INTEGER)),
  status          TEXT    NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','SOLD','UNSOLD')),
  winning_team_id TEXT    REFERENCES auction_teams(id),
  sold_price      INTEGER CHECK (sold_price IS NULL OR (sold_price > 0 AND sold_price = CAST(sold_price AS INTEGER))),
  sold_at         TEXT,
  unsold_count    INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((status = 'SOLD') = (winning_team_id IS NOT NULL AND sold_price IS NOT NULL AND sold_at IS NOT NULL))
);

CREATE TABLE auction_sales (
  id              TEXT    PRIMARY KEY,
  player_id       TEXT    NOT NULL REFERENCES auction_players(player_id),
  team_id         TEXT    NOT NULL REFERENCES auction_teams(id),
  sold_price      INTEGER NOT NULL CHECK (sold_price > 0 AND sold_price = CAST(sold_price AS INTEGER)),
  confirmed_at    TEXT    NOT NULL,
  admin_id        TEXT    NOT NULL,
  idempotency_key TEXT    NOT NULL UNIQUE,
  reversed_at     TEXT,
  reversed_by     TEXT,
  reversal_reason TEXT,
  lot_id          TEXT,
  lot_number      INTEGER CHECK (lot_number IS NULL OR lot_number > 0),
  CHECK ((reversed_at IS NULL) = (reversed_by IS NULL) AND (reversed_at IS NULL) = (reversal_reason IS NULL))
);

CREATE TABLE auction_corrections (
  id                  TEXT PRIMARY KEY,
  action              TEXT NOT NULL CHECK (action IN ('CHANGE_PRICE','CHANGE_TEAM','CHANGE_PRICE_TEAM','UNDO_SALE','REOPEN_PLAYER')),
  player_id           TEXT NOT NULL REFERENCES auction_players(player_id),
  original_sale_id    TEXT REFERENCES auction_sales(id),
  replacement_sale_id TEXT UNIQUE REFERENCES auction_sales(id),
  from_team_id        TEXT REFERENCES auction_teams(id),
  to_team_id          TEXT REFERENCES auction_teams(id),
  from_price          INTEGER,
  to_price            INTEGER CHECK (to_price IS NULL OR (to_price > 0 AND to_price = CAST(to_price AS INTEGER))),
  reason              TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 5 AND 300),
  admin_id            TEXT NOT NULL,
  created_at          TEXT NOT NULL,
  idempotency_key     TEXT NOT NULL UNIQUE,
  CHECK (
    (action IN ('CHANGE_PRICE','CHANGE_TEAM','CHANGE_PRICE_TEAM')
      AND original_sale_id IS NOT NULL AND replacement_sale_id IS NOT NULL
      AND from_team_id IS NOT NULL AND to_team_id IS NOT NULL AND from_price IS NOT NULL AND to_price IS NOT NULL)
    OR (action = 'UNDO_SALE'
      AND original_sale_id IS NOT NULL AND replacement_sale_id IS NULL
      AND from_team_id IS NOT NULL AND to_team_id IS NULL AND from_price IS NOT NULL AND to_price IS NULL)
    OR (action = 'REOPEN_PLAYER'
      AND original_sale_id IS NULL AND replacement_sale_id IS NULL
      AND from_team_id IS NULL AND to_team_id IS NULL AND from_price IS NULL AND to_price IS NULL)
  ),
  CHECK (action <> 'CHANGE_PRICE' OR (from_team_id = to_team_id AND from_price <> to_price)),
  CHECK (action <> 'CHANGE_TEAM' OR (from_team_id <> to_team_id AND from_price = to_price)),
  CHECK (action <> 'CHANGE_PRICE_TEAM' OR (from_team_id <> to_team_id AND from_price <> to_price))
);

-- Refill parent-first, in original row order.
INSERT INTO auction_players (player_id, photo_key, name, role, sheet_order, base_price, status, winning_team_id, sold_price, sold_at, unsold_count)
SELECT player_id, photo_key, name, CASE role WHEN 'ALL ROUNDER' THEN 'ALL-ROUNDER' ELSE role END,
       sheet_order, (SELECT minimum_bid FROM auction_settings WHERE id = 1), status, winning_team_id, sold_price, sold_at, unsold_count
FROM vc_copy_players ORDER BY rowid;

INSERT INTO auction_sales (id, player_id, team_id, sold_price, confirmed_at, admin_id, idempotency_key, reversed_at, reversed_by, reversal_reason)
SELECT id, player_id, team_id, sold_price, confirmed_at, admin_id, idempotency_key, reversed_at, reversed_by, reversal_reason
FROM vc_copy_sales ORDER BY rowid;

INSERT INTO auction_corrections (id, action, player_id, original_sale_id, replacement_sale_id, from_team_id, to_team_id, from_price, to_price, reason, admin_id, created_at, idempotency_key)
SELECT id, action, player_id, original_sale_id, replacement_sale_id, from_team_id, to_team_id, from_price, to_price, reason, admin_id, created_at, idempotency_key
FROM vc_copy_corrections ORDER BY rowid;

DROP TABLE vc_copy_corrections;
DROP TABLE vc_copy_sales;
DROP TABLE vc_copy_players;

-- Players: list order, and the time of every change.
CREATE INDEX auction_players_order ON auction_players(sheet_order);
CREATE TRIGGER auction_players_touch AFTER UPDATE ON auction_players
WHEN NEW.updated_at IS OLD.updated_at
BEGIN
  UPDATE auction_players SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE player_id = NEW.player_id;
END;

-- Sales (as 0001/0003, plus the lot columns in the immutable set).
CREATE UNIQUE INDEX auction_sales_one_live_per_player ON auction_sales(player_id) WHERE reversed_at IS NULL;
CREATE INDEX auction_sales_team ON auction_sales(team_id) WHERE reversed_at IS NULL;
CREATE TRIGGER auction_sales_guard_update BEFORE UPDATE ON auction_sales
WHEN OLD.reversed_at IS NOT NULL
  OR NEW.id IS NOT OLD.id OR NEW.player_id IS NOT OLD.player_id OR NEW.team_id IS NOT OLD.team_id
  OR NEW.sold_price IS NOT OLD.sold_price OR NEW.confirmed_at IS NOT OLD.confirmed_at
  OR NEW.admin_id IS NOT OLD.admin_id OR NEW.idempotency_key IS NOT OLD.idempotency_key
  OR NEW.lot_id IS NOT OLD.lot_id OR NEW.lot_number IS NOT OLD.lot_number
BEGIN
  SELECT RAISE(ABORT, 'auction_sales rows are immutable; only a single reversal is allowed');
END;
CREATE TRIGGER auction_sales_no_delete BEFORE DELETE ON auction_sales
WHEN NOT EXISTS (SELECT 1 FROM auction_reset_guard)
BEGIN
  SELECT RAISE(ABORT, 'auction_sales rows cannot be deleted');
END;
-- New: a team never holds more live purchases than players_per_team and never spends beyond its budget.
CREATE TRIGGER auction_sales_quota_budget BEFORE INSERT ON auction_sales
WHEN (SELECT COUNT(*) FROM auction_sales WHERE team_id = NEW.team_id AND reversed_at IS NULL)
       >= (SELECT players_per_team FROM auction_settings WHERE id = 1)
  OR (SELECT COALESCE(SUM(sold_price), 0) FROM auction_sales WHERE team_id = NEW.team_id AND reversed_at IS NULL) + NEW.sold_price
       > (SELECT initial_budget FROM auction_teams WHERE id = NEW.team_id)
BEGIN
  SELECT RAISE(ABORT, 'auction_sales: team quota or budget exceeded');
END;

-- Corrections (as 0002/0003).
CREATE UNIQUE INDEX auction_corrections_one_per_sale ON auction_corrections(original_sale_id) WHERE original_sale_id IS NOT NULL;
CREATE INDEX auction_corrections_player ON auction_corrections(player_id);
CREATE TRIGGER auction_corrections_no_update BEFORE UPDATE ON auction_corrections
BEGIN
  SELECT RAISE(ABORT, 'auction_corrections is append-only');
END;
CREATE TRIGGER auction_corrections_no_delete BEFORE DELETE ON auction_corrections
WHEN NOT EXISTS (SELECT 1 FROM auction_reset_guard)
BEGIN
  SELECT RAISE(ABORT, 'auction_corrections is append-only');
END;

-- 3 ------------------------------------------------------------------------------------------
CREATE TABLE auction_bids (
  id              TEXT    PRIMARY KEY,
  lot_id          TEXT    NOT NULL,
  player_id       TEXT    NOT NULL REFERENCES auction_players(player_id),
  team_id         TEXT    NOT NULL REFERENCES auction_teams(id),
  amount          INTEGER NOT NULL CHECK (amount > 0 AND amount = CAST(amount AS INTEGER)),
  admin_id        TEXT    NOT NULL,
  created_at      TEXT    NOT NULL,
  idempotency_key TEXT    NOT NULL UNIQUE,
  retracted_at    TEXT,
  retracted_by    TEXT,
  CHECK ((retracted_at IS NULL) = (retracted_by IS NULL))
);
-- Two live bids never share an amount in one lot (duplicate or simultaneous submissions).
CREATE UNIQUE INDEX auction_bids_one_live_amount ON auction_bids(lot_id, amount) WHERE retracted_at IS NULL;
CREATE INDEX auction_bids_player ON auction_bids(player_id);

-- Every new live bid must beat the highest live bid of its lot.
CREATE TRIGGER auction_bids_rising BEFORE INSERT ON auction_bids
WHEN NEW.amount <= COALESCE((SELECT MAX(amount) FROM auction_bids WHERE lot_id = NEW.lot_id AND retracted_at IS NULL), 0)
BEGIN
  SELECT RAISE(ABORT, 'auction_bids: a bid must be higher than the current highest bid');
END;

-- A bid may be retracted once; nothing else about it ever changes.
CREATE TRIGGER auction_bids_guard_update BEFORE UPDATE ON auction_bids
WHEN OLD.retracted_at IS NOT NULL
  OR NEW.id IS NOT OLD.id OR NEW.lot_id IS NOT OLD.lot_id OR NEW.player_id IS NOT OLD.player_id
  OR NEW.team_id IS NOT OLD.team_id OR NEW.amount IS NOT OLD.amount OR NEW.admin_id IS NOT OLD.admin_id
  OR NEW.created_at IS NOT OLD.created_at OR NEW.idempotency_key IS NOT OLD.idempotency_key
BEGIN
  SELECT RAISE(ABORT, 'auction_bids rows are immutable; only a single retraction is allowed');
END;

-- Bids are cleared only by an audited HARD RESET (same guard as sales, events and corrections).
CREATE TRIGGER auction_bids_no_delete BEFORE DELETE ON auction_bids
WHEN NOT EXISTS (SELECT 1 FROM auction_reset_guard)
BEGIN
  SELECT RAISE(ABORT, 'auction_bids rows cannot be deleted');
END;

-- 4 ------------------------------------------------------------------------------------------
CREATE UNIQUE INDEX auction_icons_unique_name ON auction_icons(icon_name COLLATE NOCASE);
