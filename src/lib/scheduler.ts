import { deleteExpiredOrders } from "./orders";
import { sendDueReminders } from "./push";

const REMINDER_TICK_MS = 15_000;
const CLEANUP_EVERY_MS = 10 * 60 * 1000;

const store = globalThis as {
  pagerSchedulerStarted?: boolean;
  pagerTickRunning?: boolean;
  pagerLastCleanup?: number;
};

/**
 * جولة واحدة: يرسل التذكيرات المستحقة وينظف القديم كل عشر دقائق.
 * تُستدعى من المؤقت الداخلي ومن /api/cron/tick معاً؛ المطالبة بالتذكير تتم داخل معاملة
 * في القاعدة، فلا يُرسَل تذكير مرتين ولو تزامن الاستدعاءان.
 */
export async function runTick(now = Date.now()) {
  if (store.pagerTickRunning) return { skipped: true, reminders: 0, deleted: 0 };
  store.pagerTickRunning = true;
  try {
    const reminders = await sendDueReminders();
    let deleted = 0;
    if (now - (store.pagerLastCleanup ?? 0) >= CLEANUP_EVERY_MS) {
      store.pagerLastCleanup = now;
      deleted = deleteExpiredOrders(now);
    }
    return { skipped: false, reminders, deleted };
  } finally {
    store.pagerTickRunning = false;
  }
}

/** مؤقت داخلي للسيرفر الدائم؛ على الاستضافة التي توقف التطبيق حين يخمل يكمله Cron. */
export function startScheduler() {
  if (store.pagerSchedulerStarted) return;
  store.pagerSchedulerStarted = true;
  const tick = () =>
    runTick().catch((error) => console.error("[pager] فشلت جولة التذكير والتنظيف", error));
  void tick();
  setInterval(tick, REMINDER_TICK_MS).unref();
}
