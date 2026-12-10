import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** كل عنصر ترحيلة واحدة؛ يُضاف الجديد في آخر المصفوفة ولا يُعدَّل القديم أبداً. */
const migrations = [
  `
  CREATE TABLE orders (
    token            TEXT PRIMARY KEY,
    restaurant_slug  TEXT    NOT NULL,
    business_day     TEXT    NOT NULL,
    number           INTEGER NOT NULL,
    status           TEXT    NOT NULL CHECK (status IN ('preparing', 'ready', 'collected', 'cancelled')),
    closed_from      TEXT,
    created_at       INTEGER NOT NULL,
    ready_at         INTEGER,
    closed_at        INTEGER,
    alert_count      INTEGER NOT NULL DEFAULT 0,
    last_alert_at    INTEGER,
    acknowledged_at  INTEGER,
    last_seen_at     INTEGER,
    UNIQUE (restaurant_slug, business_day, number)
  );
  CREATE INDEX orders_by_restaurant ON orders (restaurant_slug, created_at);
  CREATE INDEX orders_pending_alerts ON orders (status, acknowledged_at, last_alert_at);

  CREATE TABLE push_subscriptions (
    order_token  TEXT NOT NULL REFERENCES orders (token) ON DELETE CASCADE,
    endpoint     TEXT NOT NULL,
    p256dh       TEXT NOT NULL,
    auth         TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    PRIMARY KEY (order_token, endpoint)
  );
  `,
];

export function openDatabase(file: string): DatabaseSync {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

/** يُقرأ رقم النسخة بعد أخذ القفل، كي لا تطبّق عمليتان تقلعان معاً نفس الترحيلة. */
function migrate(db: DatabaseSync) {
  let pending = true;
  while (pending) {
    pending = transaction(db, () => {
      const { user_version: version } = db.prepare("PRAGMA user_version").get() as {
        user_version: number;
      };
      if (version >= migrations.length) return false;
      db.exec(migrations[version]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      return true;
    });
  }
}

export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// على globalThis كي لا تُفتح اتصالات جديدة مع كل تحديث ساخن في التطوير.
const store = globalThis as { pagerDb?: DatabaseSync };

/**
 * PAGER_DB_PATH يقبل "~/" لمجلد المستخدم؛ على الاستضافة المُدارة يجب أن يكون خارج مجلد
 * التطبيق، فإعادة النشر تستبدل ذلك المجلد كاملاً.
 */
export function databasePath(): string {
  const configured = process.env.PAGER_DB_PATH?.trim();
  if (!configured) return path.join(process.cwd(), "data", "pager.db");
  return configured.startsWith("~/") ? path.join(homedir(), configured.slice(2)) : configured;
}

export function getDb(): DatabaseSync {
  store.pagerDb ??= openDatabase(databasePath());
  return store.pagerDb;
}

export function setDbForTesting(db: DatabaseSync) {
  store.pagerDb = db;
}
