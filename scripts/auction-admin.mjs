#!/usr/bin/env node
/**
 * Auction admin accounts. Only a PBKDF2-SHA256 hash (50,000 iterations, random salt) of each
 * password is stored, in the format src/auction/auth.ts reads: name:pbkdf2:<iterations>:<salt>:<hash>.
 *
 * Production (Worker secrets):
 *
 *   node scripts/auction-admin.mjs <name> [<name> …]
 *
 *   For each name it generates a long random password and shows it ONCE in this terminal, then
 *   prints two secret values:
 *     npx wrangler secret put AUCTION_ADMINS          (paste the accounts line)
 *     npx wrangler secret put AUCTION_SESSION_SECRET  (paste the session key; only needed once —
 *                                                      changing it signs every admin out)
 *   To rotate passwords, run this again and replace AUCTION_ADMINS.
 *
 * Local preview only (.dev.vars; never production):
 *
 *   npm run auction:local-admin -- <name> [--super]
 *
 *   Asks for a password you choose (typed twice, never shown) and saves the account in .dev.vars,
 *   replacing an existing local account of that name. --super also lists it in AUCTION_SUPER_ADMINS;
 *   without it the account is an auctioneer. Other accounts and every other line are kept as they
 *   are. Nothing secret is printed. Restart the local preview afterwards so it reads the file.
 *   --password-stdin reads the password from standard input instead (scripted local tests).
 */
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ITERATIONS = 50_000; // Workers allow at most 100,000; this keeps login well within CPU limits.
const NAME = /^[a-z0-9_-]{2,32}$/i;
const ENTRY = /^[A-Za-z0-9_-]{2,32}:pbkdf2:50000:[0-9a-f]{32,}:[0-9a-f]{64}$/; // what src/auction/auth.ts accepts

function accountEntry(name, password) {
  const salt = randomBytes(16).toString("hex");
  const hash = pbkdf2Sync(password, Buffer.from(salt, "hex"), ITERATIONS, 32, "sha256").toString("hex");
  return `${name}:pbkdf2:${ITERATIONS}:${salt}:${hash}`;
}

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.includes("--local")) await local(args.filter((a) => a !== "--local"));
else production(args);

// ---- Production -----------------------------------------------------------------------------

function production(names) {
  if (!names.length || names.some((n) => !NAME.test(n))) {
    console.error("Usage: node scripts/auction-admin.mjs <name> [<name> …]   (letters, digits, - or _, 2–32 chars)");
    console.error("       npm run auction:local-admin -- <name> [--super]   (local preview account in .dev.vars)");
    process.exit(1);
  }

  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no look-alikes
  const password = () => {
    let out = "";
    while (out.length < 24) for (const b of randomBytes(32)) if (b < 220 && out.length < 24) out += alphabet[b % alphabet.length]; // 220 = 4 × 55: unbiased
    return out.replace(/(.{6})(?!$)/g, "$1-");
  };

  const entries = names.map((raw) => {
    const name = raw.toLowerCase();
    const pw = password();
    console.log(`\n  Admin: ${name}\n  Password: ${pw}`);
    return accountEntry(name, pw);
  });

  console.log("\nAUCTION_ADMINS (npx wrangler secret put AUCTION_ADMINS):\n");
  console.log(entries.join(";"));
  console.log("\nAUCTION_SESSION_SECRET (npx wrangler secret put AUCTION_SESSION_SECRET — set once):\n");
  console.log(randomBytes(32).toString("hex"));
  console.log("");
}

// ---- Local preview (.dev.vars) ----------------------------------------------------------------

async function local(rest) {
  const flags = rest.filter((a) => a.startsWith("--"));
  const names = rest.filter((a) => !a.startsWith("--"));
  if (names.length !== 1 || !NAME.test(names[0]) || flags.some((f) => f !== "--super" && f !== "--password-stdin")) {
    fail("Usage: npm run auction:local-admin -- <name> [--super]   (letters, digits, - or _, 2–32 chars)");
  }
  const name = names[0].toLowerCase();
  const superAdmin = flags.includes("--super");
  const file = fileURLToPath(new URL("../.dev.vars", import.meta.url));

  const password = flags.includes("--password-stdin") ? await pipedPassword() : await typedPassword(name);
  const problem = passwordProblem(password, name);
  if (problem) fail(`${problem} Nothing was changed.`);

  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  const { text, others, sessionSecretCreated } = updateDevVars(before, name, accountEntry(name, password), superAdmin);
  writeFileSync(file, text, { mode: 0o600 }); // rewrites the file in place: an existing file keeps its permissions
  if ((statSync(file).mode & 0o077) !== 0) chmodSync(file, 0o600);
  if (readFileSync(file, "utf8") !== text) fail(".dev.vars could not be written completely. Check the file and run this again.");

  console.log(`\n✓ Local account "${name}" saved in .dev.vars as ${superAdmin ? "SUPER ADMIN" : "AUCTIONEER"} (local preview only).`);
  console.log(`  Other local accounts kept: ${others.length ? others.join(", ") : "none"}.`);
  if (sessionSecretCreated) console.log("  A local session secret was created.");
  console.log("  Production accounts and Worker secrets were not touched.");
  console.log("\n  Next: restart the local preview (Ctrl+C, then: npx opennextjs-cloudflare preview)");
  console.log(`  and sign in as "${name}" at http://localhost:8787/auction/admin\n`);
}

async function typedPassword(name) {
  if (!process.stdin.isTTY) fail("Run this in a terminal so the password can be typed without being shown.");
  console.log(`\nLocal password for "${name}" — local preview only; production is not affected.`);
  console.log("At least 10 characters. Nothing appears while you type.\n");
  const first = await hidden("  Password: ");
  const problem = passwordProblem(first, name);
  if (problem) fail(`${problem} Nothing was changed.`);
  if ((await hidden("  Repeat password: ")) !== first) fail("The two passwords do not match. Nothing was changed.");
  return first;
}

/** Reads one line from the terminal without echoing it. */
function hidden(prompt) {
  const { stdin, stdout } = process;
  stdout.write(prompt);
  return new Promise((resolve) => {
    let value = "";
    const finish = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      resolve(value);
    };
    const onData = (chunk) => {
      if (chunk.startsWith("\u001b")) return; // arrow keys and other escape sequences
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return finish();
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          stdout.write("\nCancelled. Nothing was changed.\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = [...value].slice(0, -1).join("");
        else if (ch === "\u0015") value = ""; // Ctrl+U clears the line
        else if (ch >= " ") value += ch;
      }
    };
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function pipedPassword() {
  if (process.stdin.isTTY) fail("--password-stdin reads a piped password; to type one, leave the option out.");
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data.split(/\r?\n/)[0];
}

function passwordProblem(password, name) {
  if ([...password].length < 10) return "Use at least 10 characters.";
  if (password.length > 256) return "Use at most 256 characters."; // the sign-in form sends up to 256
  if (password !== password.trim()) return "The password must not start or end with a space.";
  if (password.toLowerCase().includes(name)) return "The password must not contain the admin name.";
  return null;
}

/**
 * Sets the account in AUCTION_ADMINS, adds or removes it in AUCTION_SUPER_ADMINS and makes sure a
 * session secret exists. Only those lines change; anything else in the file stays byte for byte.
 */
function updateDevVars(original, name, entry, superAdmin) {
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const lines = original ? original.split(/\r?\n/) : ["# --- Auction: LOCAL PREVIEW ONLY (never use in production) ---", ""];
  const changed = new Set();

  const find = (key) => {
    const at = lines.flatMap((line, i) => (line.startsWith(`${key}=`) ? [i] : []));
    if (at.length > 1) fail(`${key} appears ${at.length} times in .dev.vars. Keep one line and run this again. Nothing was changed.`);
    return at.length ? at[0] : -1;
  };
  const read = (i) => {
    if (i < 0) return "";
    const raw = lines[i].slice(lines[i].indexOf("=") + 1).trim();
    const quoted = /^(["'])(.*)\1$/.exec(raw);
    return quoted ? quoted[2] : raw.replace(/\s+#.*$/, "");
  };
  const write = (key, i, value) => {
    const line = `${key}="${value}"`;
    if (i >= 0) {
      if (lines[i] !== line) changed.add(i);
      lines[i] = line;
    } else {
      // New keys go at the end of the file, before its final newline.
      const at = lines[lines.length - 1] === "" ? lines.length - 1 : lines.length;
      lines.splice(at, 0, line);
    }
  };

  const adminsAt = find("AUCTION_ADMINS");
  const accounts = read(adminsAt).split(";").map((e) => e.trim()).filter(Boolean);
  const own = (e) => e.split(":")[0].toLowerCase() === name;
  const first = accounts.findIndex(own);
  const nextAccounts = first >= 0 ? accounts.flatMap((e, i) => (i === first ? [entry] : own(e) ? [] : [e])) : [...accounts, entry];
  write("AUCTION_ADMINS", adminsAt, nextAccounts.join(";"));

  const supersAt = find("AUCTION_SUPER_ADMINS");
  const supers = read(supersAt).split(/[\s,;]+/).filter(Boolean);
  const nextSupers = [...supers.filter((n) => n.toLowerCase() !== name), ...(superAdmin ? [name] : [])];
  if (supersAt >= 0 || superAdmin) write("AUCTION_SUPER_ADMINS", supersAt, nextSupers.join(","));

  const secretAt = find("AUCTION_SESSION_SECRET");
  const sessionSecretCreated = read(secretAt).length < 32;
  if (sessionSecretCreated) write("AUCTION_SESSION_SECRET", secretAt, randomBytes(32).toString("hex"));

  // Checks before anything is written: the account reads back exactly as the server reads it, the
  // other accounts are unchanged and no other line of the file moved or changed.
  const text = lines.join(eol);
  const parsed = read(lines.findIndex((l) => l.startsWith("AUCTION_ADMINS="))).split(";").map((e) => e.trim()).filter(Boolean);
  const others = accounts.filter((e) => !own(e));
  const old = original.split(/\r?\n/);
  const ok =
    parsed.filter(own).length === 1 &&
    ENTRY.test(parsed.find(own) ?? "") &&
    parsed.length === others.length + 1 &&
    others.every((e) => parsed.includes(e)) &&
    (!original || old.slice(0, old.at(-1) === "" ? -1 : undefined).every((l, i) => changed.has(i) || lines[i] === l));
  if (!ok) fail("The updated .dev.vars did not pass its checks. Nothing was changed.");

  return { text, others: others.map((e) => e.split(":")[0].toLowerCase()), sessionSecretCreated };
}
