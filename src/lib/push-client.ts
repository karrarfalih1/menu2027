"use client";

export type PushSupport = "supported" | "ios-install" | "unsupported";
export type PushResult = "subscribed" | "denied" | "failed";

export function isIOS() {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** على iOS لا تتوفر الإشعارات إلا بعد إضافة الصفحة إلى الشاشة الرئيسية. */
export function detectPushSupport(): PushSupport {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) {
    return "supported";
  }
  return isIOS() && !isStandalone() ? "ios-install" : "unsupported";
}

function base64UrlToBytes(value: string) {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array) {
  if (!a || a.byteLength !== b.byteLength) return false;
  const view = new Uint8Array(a);
  return view.every((byte, i) => byte === b[i]);
}

export function registerServiceWorker() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

/**
 * يطلب الإذن (إن لزم) ويشترك ويربط الاشتراك بالطلب.
 * askPermission=false للاشتراك الصامت حين يكون الإذن ممنوحاً مسبقاً من زيارة سابقة.
 */
export async function subscribeOrder(
  token: string,
  vapidPublicKey: string,
  askPermission: boolean,
): Promise<PushResult> {
  try {
    let permission = Notification.permission;
    if (permission === "default" && askPermission) permission = await Notification.requestPermission();
    if (permission === "denied") return "denied";
    if (permission !== "granted") return "failed";

    const registration = await registerServiceWorker();
    await navigator.serviceWorker.ready;
    const key = base64UrlToBytes(vapidPublicKey);
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    });

    const response = await fetch(`/api/orders/${token}/subscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscription),
    });
    return response.ok ? "subscribed" : "failed";
  } catch {
    return "failed";
  }
}
