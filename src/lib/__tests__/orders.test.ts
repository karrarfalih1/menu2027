import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase, setDbForTesting } from "../db";
import {
  acknowledgeOrder,
  applyOrderAction,
  businessDay,
  claimDueReminders,
  createOrder,
  deleteExpiredOrders,
  getOrder,
  getPublicBoard,
  getStaffBoard,
  isValidToken,
  listSubscriptions,
  MAX_ALERTS,
  OrderError,
  REMINDER_INTERVAL_MS,
  saveSubscription,
  deleteSubscriptionEverywhere,
} from "../orders";

const TZ = "Asia/Baghdad";
// 2026-12-10 12:00 بتوقيت بغداد (UTC+3)
const NOON = Date.UTC(2026, 11, 10, 9, 0, 0);

beforeEach(() => setDbForTesting(openDatabase(":memory:")));

describe("businessDay", () => {
  it("يبدأ اليوم التشغيلي الرابعة فجراً بتوقيت المطعم", () => {
    expect(businessDay(NOON, TZ)).toBe("2026-12-10");
    const threeAm = Date.UTC(2026, 11, 11, 0, 0, 0); // 03:00 بغداد
    expect(businessDay(threeAm, TZ)).toBe("2026-12-10");
    const fiveAm = Date.UTC(2026, 11, 11, 2, 0, 0); // 05:00 بغداد
    expect(businessDay(fiveAm, TZ)).toBe("2026-12-11");
  });
});

describe("createOrder", () => {
  it("يرقّم تسلسلياً لكل مطعم ويصفّر مع اليوم التشغيلي الجديد", () => {
    expect(createOrder("demo", TZ, NOON).number).toBe(1);
    expect(createOrder("demo", TZ, NOON + 1000).number).toBe(2);
    expect(createOrder("other", TZ, NOON).number).toBe(1);
    expect(createOrder("demo", TZ, NOON + 24 * 3600_000).number).toBe(1);
  });

  it("يولّد رابطاً غير قابل للتخمين", () => {
    const a = createOrder("demo", TZ, NOON);
    const b = createOrder("demo", TZ, NOON);
    expect(isValidToken(a.token)).toBe(true);
    expect(a.token).not.toBe(b.token);
    expect(getOrder("not-a-token")).toBeNull();
  });
});

describe("applyOrderAction", () => {
  it("يمر بدورة الحياة كاملة", () => {
    const { token } = createOrder("demo", TZ, NOON);
    const ready = applyOrderAction("demo", token, "ready", NOON + 60_000);
    expect(ready).toMatchObject({ status: "ready", readyAt: NOON + 60_000, alertCount: 1 });
    const collected = applyOrderAction("demo", token, "collect", NOON + 120_000);
    expect(collected).toMatchObject({ status: "collected", closedAt: NOON + 120_000 });
  });

  it("يرفض الانتقالات غير المسموحة", () => {
    const { token } = createOrder("demo", TZ, NOON);
    expect(() => applyOrderAction("demo", token, "realert")).toThrow(OrderError);
    expect(() => applyOrderAction("demo", token, "reopen")).toThrow(OrderError);
    applyOrderAction("demo", token, "ready");
    expect(() => applyOrderAction("demo", token, "ready")).toThrow(OrderError);
    applyOrderAction("demo", token, "collect");
    expect(() => applyOrderAction("demo", token, "cancel")).toThrow(OrderError);
  });

  it("لا يسمح لمطعم بتعديل طلب مطعم آخر", () => {
    const { token } = createOrder("demo", TZ, NOON);
    expect(() => applyOrderAction("other", token, "ready")).toThrow("الطلب غير موجود");
  });

  it("التراجع يعيد الطلب خطوة واحدة إلى حالته السابقة", () => {
    const { token } = createOrder("demo", TZ, NOON);
    applyOrderAction("demo", token, "ready");
    expect(applyOrderAction("demo", token, "reopen")).toMatchObject({
      status: "preparing",
      readyAt: null,
      alertCount: 0,
    });
    applyOrderAction("demo", token, "cancel");
    expect(applyOrderAction("demo", token, "reopen").status).toBe("preparing");
    applyOrderAction("demo", token, "ready");
    applyOrderAction("demo", token, "collect");
    expect(applyOrderAction("demo", token, "reopen").status).toBe("ready");
  });

  it("إعادة التنبيه تزيد العداد وتلغي تأكيد الزبون", () => {
    const { token } = createOrder("demo", TZ, NOON);
    applyOrderAction("demo", token, "ready", NOON);
    acknowledgeOrder(token, NOON + 1000);
    expect(getOrder(token)?.acknowledgedAt).toBe(NOON + 1000);
    const realerted = applyOrderAction("demo", token, "realert", NOON + 2000);
    expect(realerted).toMatchObject({ alertCount: 2, acknowledgedAt: null });
  });
});

describe("acknowledgeOrder", () => {
  it("لا يؤثر إلا على طلب جاهز", () => {
    const { token } = createOrder("demo", TZ, NOON);
    expect(acknowledgeOrder(token)?.acknowledgedAt).toBeNull();
    expect(acknowledgeOrder("x".repeat(22))).toBeNull();
  });
});

describe("claimDueReminders", () => {
  it("يذكّر كل فترة حتى الحد الأقصى ويتوقف عند تأكيد الزبون", () => {
    const a = createOrder("demo", TZ, NOON);
    const b = createOrder("demo", TZ, NOON);
    applyOrderAction("demo", a.token, "ready", NOON);
    applyOrderAction("demo", b.token, "ready", NOON);
    acknowledgeOrder(b.token, NOON + 1000);

    expect(claimDueReminders(NOON + REMINDER_INTERVAL_MS - 1)).toHaveLength(0);
    let t = NOON;
    for (let alert = 2; alert <= MAX_ALERTS; alert++) {
      t += REMINDER_INTERVAL_MS;
      const due = claimDueReminders(t);
      expect(due.map((o) => o.token)).toEqual([a.token]);
      expect(due[0].alertCount).toBe(alert);
    }
    expect(claimDueReminders(t + REMINDER_INTERVAL_MS * 10)).toHaveLength(0);
  });
});

describe("boards", () => {
  it("يفصل النشط عن المغلق ولا يكشف الروابط في الشاشة العامة", () => {
    const a = createOrder("demo", TZ, NOON);
    const b = createOrder("demo", TZ, NOON + 1);
    const c = createOrder("demo", TZ, NOON + 2);
    applyOrderAction("demo", b.token, "ready", NOON + 10);
    applyOrderAction("demo", c.token, "cancel", NOON + 20);

    const staff = getStaffBoard("demo", NOON + 30);
    expect(staff.active.map((o) => o.number)).toEqual([a.number, b.number]);
    expect(staff.recent.map((o) => o.number)).toEqual([c.number]);

    const board = getPublicBoard("demo", NOON + 30);
    expect(board).toEqual({ preparing: [1], ready: [{ number: 2, readyAt: NOON + 10 }] });
    expect(JSON.stringify(board)).not.toContain(a.token);
  });
});

describe("subscriptions & cleanup", () => {
  it("يحفظ الاشتراك بلا تكرار ويحذفه مع الطلب المنتهي", () => {
    const { token } = createOrder("demo", TZ, NOON);
    const keys = { endpoint: "https://push.example/1", p256dh: "k", auth: "a" };
    saveSubscription(token, keys);
    saveSubscription(token, { ...keys, auth: "b" });
    expect(listSubscriptions(token)).toEqual([{ ...keys, auth: "b" }]);

    deleteSubscriptionEverywhere(keys.endpoint);
    expect(listSubscriptions(token)).toEqual([]);

    saveSubscription(token, keys);
    expect(deleteExpiredOrders(NOON + 49 * 3600_000)).toBe(1);
    expect(getOrder(token)).toBeNull();
    expect(listSubscriptions(token)).toEqual([]);
  });
});
