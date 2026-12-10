// Service Worker البيجر: يعرض إشعار "طلبك جاهز" حتى والصفحة مغلقة أو الهاتف مقفل.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {}

  const url = data.url || "/";
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(data.title || "طلبك جاهز", {
        body: data.body || "تفضّل لاستلامه",
        tag: data.tag || "order",
        renotify: true,
        requireInteraction: true,
        vibrate: [500, 150, 500, 150, 900],
        icon: "/icons/icon-192.png",
        dir: "rtl",
        lang: "ar",
        data: { url },
      });
      // الصفحات المفتوحة تعيد المزامنة فوراً فترن حتى لو كان بثها منقطعاً.
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) client.postMessage({ type: "order-update" });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).pathname === target.pathname && "focus" in client) return client.focus();
      }
      return self.clients.openWindow(target.href);
    })(),
  );
});
