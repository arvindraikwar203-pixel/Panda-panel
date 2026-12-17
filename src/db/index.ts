import { drizzle, BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import * as schema from './schema.ts';
import fs from 'fs';
import { execSync } from 'child_process';

let sqlite: Database.Database;
export let db: BetterSQLite3Database<typeof schema>;
let isHealing = false;

function initDatabase() {
  sqlite = new Database('local.db');
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('busy_timeout = 5000');
  db = drizzle(sqlite, { schema });
}

function isCorruptionError(err: any): boolean {
  const errMsg = `${err?.message || ""} ${err?.code || ""}`.toLowerCase();
  return (
    errMsg.includes("malformed") ||
    errMsg.includes("corrupt") ||
    errMsg.includes("disk image") ||
    errMsg.includes("sqlite_corrupt") ||
    errMsg.includes("sqlite_notadb")
  );
}

function tryRebuildDatabaseFromExisting(): boolean {
  if (!fs.existsSync('local.db')) return false;
  const repairedPath = `local.db.repaired_${Date.now()}`;
  let src: Database.Database | null = null;
  let dst: Database.Database | null = null;

  try {
    src = new Database('local.db', { readonly: true });
    dst = new Database(repairedPath);
    dst.pragma('journal_mode = DELETE');
    dst.pragma('foreign_keys = OFF');

    const schemaItems = src
      .prepare(
        `SELECT type, name, sql FROM sqlite_master
         WHERE sql IS NOT NULL
         ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 ELSE 3 END`
      )
      .all() as Array<{ type: string; name: string; sql: string }>;

    for (const item of schemaItems) {
      if (item.type === 'table' && item.name.startsWith('sqlite_')) continue;
      if (
        item.type === 'index' &&
        (item.name === 'users_username_unique' ||
          item.name === 'users_mobile_unique' ||
          item.name === 'users_referral_code_unique')
      ) {
        continue;
      }
      dst.exec(item.sql);
    }

    const tables = schemaItems
      .filter((i) => i.type === 'table' && !i.name.startsWith('sqlite_'))
      .map((i) => i.name);

    for (const table of tables) {
      const rows = src.prepare(`SELECT * FROM "${table}"`).all() as Record<string, any>[];
      if (!rows.length) continue;
      const cols = Object.keys(rows[0]);
      const placeholders = cols.map(() => '?').join(',');
      const colList = cols.map((c) => `"${c}"`).join(',');
      const stmt = dst.prepare(
        `INSERT OR REPLACE INTO "${table}" (${colList}) VALUES (${placeholders})`
      );
      const copyTx = dst.transaction((items: Record<string, any>[]) => {
        for (const row of items) {
          stmt.run(...cols.map((c) => row[c]));
        }
      });
      copyTx(rows);
    }

    const check = dst.pragma('integrity_check') as Array<{ integrity_check: string }>;
    const ok = Array.isArray(check) && check.length === 1 && check[0]?.integrity_check === 'ok';
    if (!ok) {
      throw new Error(`Integrity check failed after rebuild: ${JSON.stringify(check)}`);
    }

    src.close();
    src = null;
    dst.close();
    dst = null;

    const timestamp = Date.now();
    const backupPath = `local.db.corrupt_${timestamp}`;
    if (fs.existsSync('local.db')) {
      try { fs.renameSync('local.db', backupPath); } catch {}
    }
    if (fs.existsSync('local.db-wal')) {
      try { fs.renameSync('local.db-wal', `${backupPath}-wal`); } catch {}
    }
    if (fs.existsSync('local.db-shm')) {
      try { fs.renameSync('local.db-shm', `${backupPath}-shm`); } catch {}
    }

    fs.renameSync(repairedPath, 'local.db');
    console.log(`✅ [HEAL] Rebuilt clean local.db from existing data (old file backed up to ${backupPath})`);
    return true;
  } catch (err: any) {
    console.warn("⚠️ [HEAL] Clean table copy failed:", err?.message || err);
    try { src?.close(); } catch {}
    try { dst?.close(); } catch {}
    if (fs.existsSync(repairedPath)) {
      try { fs.unlinkSync(repairedPath); } catch {}
    }
    return false;
  }
}

function healCorruptedDatabaseFile() {
  if (isHealing) return;
  isHealing = true;
  console.error("⚠️ [HEAL] Starting inline database repair...");
  try {
    if (sqlite) {
      try { sqlite.close(); } catch {}
    }

    const rebuilt = tryRebuildDatabaseFromExisting();
    if (!rebuilt) {
      const timestamp = Date.now();
      const backupPath = `local.db.corrupt_${timestamp}`;
      if (fs.existsSync('local.db')) {
        try { fs.renameSync('local.db', backupPath); } catch {}
        console.log(`[HEAL] Moved corrupted database to: ${backupPath}`);
      }
      if (fs.existsSync('local.db-wal')) {
        try { fs.renameSync('local.db-wal', `${backupPath}-wal`); } catch {}
      }
      if (fs.existsSync('local.db-shm')) {
        try { fs.renameSync('local.db-shm', `${backupPath}-shm`); } catch {}
      }

      try {
        console.log("[HEAL] Re-creating database schema via drizzle-kit push...");
        execSync('npx drizzle-kit push --config=drizzle.config.ts', { stdio: 'inherit' });
        if (fs.existsSync('run_restore.js')) {
          console.log("[HEAL] Restoring backup data...");
          execSync('node run_restore.js', { stdio: 'inherit' });
        }
        console.log("✅ [HEAL] Repair and restoration complete!");
      } catch (healErr: any) {
        console.error("❌ [HEAL] Error during database repair:", healErr?.message || healErr);
      }
    }

    initDatabase();
    runStartupMigrations();
  } finally {
    isHealing = false;
  }
}

function runStartupMigrations() {
  sqlite.prepare("SELECT 1").get();
  sqlite.exec(`
    DROP INDEX IF EXISTS users_username_unique;
    DROP INDEX IF EXISTS users_mobile_unique;
    DROP INDEX IF EXISTS users_referral_code_unique;
  `);
  const userCols = sqlite.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
  if (!userCols.some(c => c.name === "earned_commission")) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN earned_commission TEXT NOT NULL DEFAULT '0.00'`);
  }
  if (!userCols.some(c => c.name === "live_ticker_enabled")) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN live_ticker_enabled INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.some(c => c.name === "live_ticker_volume")) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN live_ticker_volume TEXT NOT NULL DEFAULT '0.00'`);
  }
  if (!userCols.some(c => c.name === "live_ticker_feed")) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN live_ticker_feed TEXT NOT NULL DEFAULT '[]'`);
  }
  const txCols = sqlite.prepare("PRAGMA table_info(transactions)").all() as Array<{ name: string }>;
  if (!txCols.some(c => c.name === "usdt_amount")) {
    sqlite.exec(`ALTER TABLE transactions ADD COLUMN usdt_amount TEXT`);
  }
  const settingsCols = sqlite.prepare("PRAGMA table_info(site_settings)").all() as Array<{ name: string }>;
  if (!settingsCols.some(c => c.name === "last_daily_reset_date")) {
    sqlite.exec(`ALTER TABLE site_settings ADD COLUMN last_daily_reset_date TEXT`);
  }
  const todayIst = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
  sqlite
    .prepare(`UPDATE site_settings SET last_daily_reset_date = ? WHERE last_daily_reset_date IS NULL OR trim(last_daily_reset_date) = ''`)
    .run(todayIst);
}

// First-time database initialization with safe automatic healing
try {
  initDatabase();
} catch (err: any) {
  if (isCorruptionError(err)) {
    console.log("⚠️ [INIT] SQLite database file is corrupt or malformed. Executing safe automatic self-healing repair...");
    healCorruptedDatabaseFile();
    console.log("✅ [INIT] Database successfully self-healed and re-initialized!");
  } else {
    console.error("❌ [INIT] Non-corruption error during database start:", err?.message);
    throw err;
  }
}

// A robust function that automatically heals the database if corruption or malformation is detected at runtime
export function checkAndHealDatabase(err: any): boolean {
  if (isCorruptionError(err)) {
    healCorruptedDatabaseFile();
    return true;
  }
  return false;
}

// Perform instant database integrity health check on server startup
try {
  const quickCheck = sqlite.pragma("quick_check") as Array<{ quick_check: string }>;
  const isHealthy =
    Array.isArray(quickCheck) && quickCheck.length === 1 && quickCheck[0]?.quick_check === "ok";
  if (!isHealthy) {
    throw new Error(`database disk image is malformed: ${JSON.stringify(quickCheck)}`);
  }
  runStartupMigrations();
} catch (err: any) {
  checkAndHealDatabase(err);
}
