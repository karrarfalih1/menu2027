import { EventEmitter } from "node:events";
import { getDb } from "./db";

/**
 * ناقل أحداث داخل العملية: يرسل إشارة "تغيّر شيء" فقط، والمشترك يعيد قراءة الحالة
 * من القاعدة، فلا تختلف نسخة الحالة بين المشتركين أبداً.
 * يفترض عملية Node واحدة، وهو ما يناسب SQLite.
 */
type Store = {
  pagerBus?: EventEmitter;
  pagerPresence?: Map<string, number>;
  pagerWatcher?: ReturnType<typeof setInterval>;
};
const store = globalThis as Store;

const bus = (store.pagerBus ??= new EventEmitter().setMaxListeners(0));
const presence = (store.pagerPresence ??= new Map());

const orderChannel = (token: string) => `order:${token}`;
const restaurantChannel = (slug: string) => `restaurant:${slug}`;

export function publishChange(slug: string, token: string) {
  bus.emit(orderChannel(token));
  bus.emit(restaurantChannel(slug));
}

const EXTERNAL = "external";

/**
 * إن شغّلت الاستضافة أكثر من عملية على نفس ملف القاعدة، فتغييرات العمليات الأخرى لا تمر
 * بهذا الناقل. PRAGMA data_version يتغير فقط حين يكتب اتصال آخر، فنراقبه كل ثانية
 * ما دام هناك مشتركون، ونطلب من الجميع إعادة القراءة.
 */
function watchExternalWrites() {
  if (store.pagerWatcher) return;
  const read = () =>
    (getDb().prepare("PRAGMA data_version").get() as { data_version: number }).data_version;
  let version = read();
  store.pagerWatcher = setInterval(() => {
    if (bus.listenerCount(EXTERNAL) === 0) return;
    try {
      const next = read();
      if (next !== version) {
        version = next;
        bus.emit(EXTERNAL);
      }
    } catch (error) {
      console.error("[pager] فشلت مراقبة تغييرات القاعدة", error);
    }
  }, 1000);
  store.pagerWatcher.unref();
}

function subscribe(channel: string, listener: () => void) {
  bus.on(channel, listener);
  bus.on(EXTERNAL, listener);
  watchExternalWrites();
  return () => {
    bus.off(channel, listener);
    bus.off(EXTERNAL, listener);
  };
}

export function onOrderChange(token: string, listener: () => void) {
  return subscribe(orderChannel(token), listener);
}

export function onRestaurantChange(slug: string, listener: () => void) {
  return subscribe(restaurantChannel(slug), listener);
}

/** عدد صفحات الزبون المفتوحة الآن لكل طلب؛ يظهر للموظف كـ"متصل". */
export function trackPresence(slug: string, token: string) {
  presence.set(token, (presence.get(token) ?? 0) + 1);
  bus.emit(restaurantChannel(slug));
  return () => {
    const remaining = (presence.get(token) ?? 1) - 1;
    if (remaining > 0) presence.set(token, remaining);
    else presence.delete(token);
    bus.emit(restaurantChannel(slug));
  };
}

export function isOnline(token: string) {
  return (presence.get(token) ?? 0) > 0;
}
