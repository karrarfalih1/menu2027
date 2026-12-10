import { randomBytes } from "node:crypto";
import { getDb, transaction } from "./db";
import { isOnline, publishChange } from "./events";

export type OrderStatus = "preparing" | "ready" | "collected" | "cancelled";

export type Order = {
  token: string;
  restaurantSlug: string;
  number: number;
  status: OrderStatus;
  createdAt: number;
  readyAt: number | null;
  closedAt: number | null;
  alertCount: number;
  lastAlertAt: number | null;
  acknowledgedAt: number | null;
  lastSeenAt: number | null;
};

/** ما يراه الموظف: الطلب مع حالة جهاز الزبون، ليعرف هل سيصله التنبيه فعلاً. */
export type StaffOrder = Order & { online: boolean; pushEnabled: boolean };

/** ما يُرسل لصفحة الزبون؛ بلا أي تفاصيل داخلية. */
export type CustomerOrder = Pick<
  Order,
  "token" | "number" | "status" | "createdAt" | "readyAt" | "closedAt" | "alertCount"
> & { acknowledged: boolean };

export type StaffBoard = { active: StaffOrder[]; recent: StaffOrder[] };

export type OrderAction = "ready" | "collect" | "cancel" | "reopen" | "realert";

export class OrderError extends Error {
  constructor(
    readonly code: "not_found" | "invalid_transition",
    message: string,
  ) {
    super(message);
  }
}

/** اليوم التشغيلي يبدأ الرابعة فجراً بتوقيت المطعم، كي لا يُصفَّر الترقيم وسط وردية الليل. */
const BUSINESS_DAY_START_HOUR = 4;
const ACTIVE_WINDOW_MS = 24 * 60 * 60 * 1000;
const RECENT_WINDOW_MS = 60 * 60 * 1000;
const RECENT_LIMIT = 30;
const RETENTION_MS = 48 * 60 * 60 * 1000;

export const REMINDER_INTERVAL_MS = 2 * 60 * 1000;
/** التنبيه الأول ثم ثلاثة تذكيرات كحد أقصى ما لم يؤكد الزبون الاستلام. */
export const MAX_ALERTS = 4;

type Row = {
  token: string;
  restaurant_slug: string;
  number: number;
  status: OrderStatus;
  closed_from: OrderStatus | null;
  created_at: number;
  ready_at: number | null;
  closed_at: number | null;
  alert_count: number;
  last_alert_at: number | null;
  acknowledged_at: number | null;
  last_seen_at: number | null;
};

function toOrder(row: Row): Order {
  return {
    token: row.token,
    restaurantSlug: row.restaurant_slug,
    number: row.number,
    status: row.status,
    createdAt: row.created_at,
    readyAt: row.ready_at,
    closedAt: row.closed_at,
    alertCount: row.alert_count,
    lastAlertAt: row.last_alert_at,
    acknowledgedAt: row.acknowledged_at,
    lastSeenAt: row.last_seen_at,
  };
}

export function toCustomerOrder(order: Order): CustomerOrder {
  return {
    token: order.token,
    number: order.number,
    status: order.status,
    createdAt: order.createdAt,
    readyAt: order.readyAt,
    closedAt: order.closedAt,
    alertCount: order.alertCount,
    acknowledged: order.acknowledgedAt !== null,
  };
}

export function businessDay(now: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now - BUSINESS_DAY_START_HOUR * 60 * 60 * 1000));
}

/** 128 بت عشوائية: الرابط نفسه هو صلاحية الوصول للطلب، فلا يمكن تخمينه. */
export function newToken(): string {
  return randomBytes(16).toString("base64url");
}

export function isValidToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(value);
}

function readRow(token: string): Row | undefined {
  return getDb().prepare("SELECT * FROM orders WHERE token = ?").get(token) as Row | undefined;
}

export function getOrder(token: string): Order | null {
  if (!isValidToken(token)) return null;
  const row = readRow(token);
  return row ? toOrder(row) : null;
}

export function createOrder(slug: string, timeZone: string, now = Date.now()): Order {
  const db = getDb();
  const day = businessDay(now, timeZone);
  const token = newToken();
  transaction(db, () => {
    const { next } = db
      .prepare(
        "SELECT COALESCE(MAX(number), 0) + 1 AS next FROM orders WHERE restaurant_slug = ? AND business_day = ?",
      )
      .get(slug, day) as { next: number };
    db.prepare(
      "INSERT INTO orders (token, restaurant_slug, business_day, number, status, created_at) VALUES (?, ?, ?, ?, 'preparing', ?)",
    ).run(token, slug, day, next, now);
  });
  publishChange(slug, token);
  return toOrder(readRow(token)!);
}

/**
 * ينفذ إجراء الموظف بعد التحقق من أن الانتقال مسموح من الحالة الحالية.
 * reopen هو التراجع: يعيد الطلب خطوة واحدة للوراء.
 */
export function applyOrderAction(
  slug: string,
  token: string,
  action: OrderAction,
  now = Date.now(),
): Order {
  const db = getDb();
  const order = transaction(db, () => {
    const row = isValidToken(token) ? readRow(token) : undefined;
    if (!row || row.restaurant_slug !== slug) {
      throw new OrderError("not_found", "الطلب غير موجود");
    }
    const update = (sql: string, ...params: (string | number | null)[]) =>
      db.prepare(`UPDATE orders SET ${sql} WHERE token = ?`).run(...params, token);
    const invalid = () =>
      new OrderError("invalid_transition", `لا يمكن تنفيذ هذا الإجراء على طلب حالته ${row.status}`);

    switch (action) {
      case "ready":
        if (row.status !== "preparing") throw invalid();
        update(
          "status = 'ready', ready_at = ?, alert_count = 1, last_alert_at = ?, acknowledged_at = NULL",
          now,
          now,
        );
        break;
      case "realert":
        if (row.status !== "ready") throw invalid();
        update(
          "alert_count = alert_count + 1, last_alert_at = ?, acknowledged_at = NULL",
          now,
        );
        break;
      case "collect":
      case "cancel": {
        const allowed: OrderStatus[] =
          action === "collect" ? ["ready", "preparing"] : ["preparing", "ready"];
        if (!allowed.includes(row.status)) throw invalid();
        update(
          "status = ?, closed_from = ?, closed_at = ?",
          action === "collect" ? "collected" : "cancelled",
          row.status,
          now,
        );
        break;
      }
      case "reopen":
        if (row.status === "ready") {
          update(
            "status = 'preparing', ready_at = NULL, alert_count = 0, last_alert_at = NULL, acknowledged_at = NULL",
          );
        } else if (row.status === "collected" || row.status === "cancelled") {
          update(
            "status = ?, closed_from = NULL, closed_at = NULL",
            row.closed_from ?? "preparing",
          );
        } else {
          throw invalid();
        }
        break;
    }
    return toOrder(readRow(token)!);
  });
  publishChange(slug, token);
  return order;
}

/** الزبون ضغط "وصلت": تتوقف التذكيرات ويرى الموظف أن التنبيه وصل. */
export function acknowledgeOrder(token: string, now = Date.now()): Order | null {
  const order = getOrder(token);
  if (!order) return null;
  if (order.status !== "ready" || order.acknowledgedAt !== null) return order;
  getDb()
    .prepare("UPDATE orders SET acknowledged_at = ? WHERE token = ?")
    .run(now, token);
  publishChange(order.restaurantSlug, token);
  return getOrder(token);
}

export function markSeen(token: string, now = Date.now()) {
  getDb().prepare("UPDATE orders SET last_seen_at = ? WHERE token = ?").run(now, token);
}

export function getStaffBoard(slug: string, now = Date.now()): StaffBoard {
  const db = getDb();
  const withDevice = (row: Row & { push_count: number }): StaffOrder => ({
    ...toOrder(row),
    online: isOnline(row.token),
    pushEnabled: row.push_count > 0,
  });
  const select = `
    SELECT o.*, (SELECT COUNT(*) FROM push_subscriptions p WHERE p.order_token = o.token) AS push_count
    FROM orders o`;
  const active = db
    .prepare(
      `${select} WHERE o.restaurant_slug = ? AND o.status IN ('preparing', 'ready') AND o.created_at > ?
       ORDER BY o.created_at ASC`,
    )
    .all(slug, now - ACTIVE_WINDOW_MS) as (Row & { push_count: number })[];
  const recent = db
    .prepare(
      `${select} WHERE o.restaurant_slug = ? AND o.status IN ('collected', 'cancelled') AND o.closed_at > ?
       ORDER BY o.closed_at DESC LIMIT ?`,
    )
    .all(slug, now - RECENT_WINDOW_MS, RECENT_LIMIT) as (Row & { push_count: number })[];
  return { active: active.map(withDevice), recent: recent.map(withDevice) };
}

/** الطلبات الجاهزة التي لم يؤكد زبونها الاستلام وحان موعد تذكيرها. */
export function claimDueReminders(now = Date.now()): Order[] {
  const db = getDb();
  const claimed = transaction(db, () => {
    const rows = db
      .prepare(
        `SELECT * FROM orders
         WHERE status = 'ready' AND acknowledged_at IS NULL AND alert_count < ? AND last_alert_at <= ?`,
      )
      .all(MAX_ALERTS, now - REMINDER_INTERVAL_MS) as Row[];
    const claim = db.prepare(
      "UPDATE orders SET alert_count = alert_count + 1, last_alert_at = ? WHERE token = ?",
    );
    for (const row of rows) claim.run(now, row.token);
    return rows.map((row) => toOrder(readRow(row.token)!));
  });
  for (const order of claimed) publishChange(order.restaurantSlug, order.token);
  return claimed;
}

export function deleteExpiredOrders(now = Date.now()): number {
  const result = getDb()
    .prepare("DELETE FROM orders WHERE created_at < ?")
    .run(now - RETENTION_MS);
  return Number(result.changes);
}

export type PushKeys = { endpoint: string; p256dh: string; auth: string };

export function saveSubscription(token: string, keys: PushKeys, now = Date.now()) {
  getDb()
    .prepare(
      `INSERT INTO push_subscriptions (order_token, endpoint, p256dh, auth, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (order_token, endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`,
    )
    .run(token, keys.endpoint, keys.p256dh, keys.auth, now);
}

export function listSubscriptions(token: string): PushKeys[] {
  return getDb()
    .prepare("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE order_token = ?")
    .all(token) as PushKeys[];
}

/** الاشتراك الميت (404/410) يُحذف من كل الطلبات لأن الجهاز ألغاه نهائياً. */
export function deleteSubscriptionEverywhere(endpoint: string) {
  getDb().prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);
}

/** لشاشة العرض العامة: أرقام فقط، بلا روابط الطلبات. */
export type PublicBoard = {
  preparing: number[];
  ready: { number: number; readyAt: number }[];
};

export function getPublicBoard(slug: string, now = Date.now()): PublicBoard {
  const { active } = getStaffBoard(slug, now);
  return {
    preparing: active.filter((o) => o.status === "preparing").map((o) => o.number),
    ready: active
      .filter((o) => o.status === "ready")
      .sort((a, b) => (b.readyAt ?? 0) - (a.readyAt ?? 0))
      .map((o) => ({ number: o.number, readyAt: o.readyAt ?? o.createdAt })),
  };
}
