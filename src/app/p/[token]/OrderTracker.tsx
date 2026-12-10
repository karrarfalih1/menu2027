"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { BellIcon, CheckIcon, PlusSquareIcon, ShareIcon, WifiOffIcon } from "@/components/icons";
import { isAudioUnlocked, playChime, startAlarm, unlockAudio, vibrate } from "@/lib/alarm";
import { formatElapsed, formatNumber } from "@/lib/format";
import { useEventStream, useNow } from "@/lib/live";
import type { CustomerOrder } from "@/lib/orders";
import { detectPushSupport, subscribeOrder, type PushSupport } from "@/lib/push-client";

type Props = {
  initial: CustomerOrder;
  restaurant: { name: string; slug: string };
  vapidPublicKey: string | null;
};

type PushState = "idle" | "working" | "subscribed" | "denied" | "failed";

const noopSubscribe = () => () => {};

function usePushSupport(): PushSupport | null {
  return useSyncExternalStore(noopSubscribe, detectPushSupport, () => null);
}

export function OrderTracker({ initial, restaurant, vapidPublicKey }: Props) {
  const [order, setOrder] = useState<CustomerOrder>(initial);
  const [gone, setGone] = useState(false);
  const [armed, setArmed] = useState(false);
  const [pushState, setPushState] = useState<PushState>("idle");
  const [dismissedAlert, setDismissedAlert] = useState<number | null>(null);
  const support = usePushSupport();
  const now = useNow(15_000);
  const token = initial.token;

  const resync = useCallback(async () => {
    try {
      const response = await fetch(`/api/orders/${token}`, { cache: "no-store" });
      if (response.status === 404) setGone(true);
      else if (response.ok) setOrder(await response.json());
    } catch {}
  }, [token]);

  const link = useEventStream(
    gone ? null : `/api/orders/${token}/events`,
    {
      order: (data) => setOrder(data as CustomerOrder),
      gone: () => setGone(true),
    },
    resync,
  );

  const closed = gone || order.status === "collected" || order.status === "cancelled";
  const ringing =
    !gone && order.status === "ready" && !order.acknowledged && dismissedAlert !== order.alertCount;

  // إشعار وصل عبر الـService Worker يعني أن الحالة تغيرت: نزامن فوراً ولو كان البث متأخراً.
  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return;
    const onMessage = () => void resync();
    worker.addEventListener("message", onMessage);
    return () => worker.removeEventListener("message", onMessage);
  }, [resync]);

  // إن مُنح الإذن في زيارة سابقة نربط هذا الطلب بالإشعارات بصمت، دون أي ضغطة.
  useEffect(() => {
    if (support !== "supported" || !vapidPublicKey || closed) return;
    if (Notification.permission !== "granted") return;
    let cancelled = false;
    void subscribeOrder(token, vapidPublicKey, false).then((result) => {
      if (!cancelled && result === "subscribed") setPushState("subscribed");
    });
    return () => {
      cancelled = true;
    };
  }, [support, vapidPublicKey, token, closed]);

  useEffect(() => {
    if (!ringing) return;
    const stopAlarm = startAlarm();
    const original = document.title;
    let flip = false;
    const titleTimer = setInterval(() => {
      flip = !flip;
      document.title = flip ? `🔔 طلبك رقم ${order.number} جاهز!` : original;
    }, 1000);
    return () => {
      stopAlarm();
      clearInterval(titleTimer);
      document.title = original;
    };
  }, [ringing, order.alertCount, order.number]);

  useScreenWakeLock(armed && !closed);

  async function arm() {
    const audioReady = unlockAudio();
    vibrate(60);
    if (audioReady) playChime(0.35);
    setArmed(true);
    if (support === "supported" && vapidPublicKey) {
      setPushState("working");
      setPushState(await subscribeOrder(token, vapidPublicKey, true));
    }
  }

  async function acknowledge() {
    if (!isAudioUnlocked()) unlockAudio();
    setDismissedAlert(order.alertCount);
    try {
      const response = await fetch(`/api/orders/${token}/ack`, { method: "POST" });
      if (response.ok) setOrder(await response.json());
    } catch {}
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-8 pb-10">
      <header className="text-center">
        <p className="text-sm font-bold text-stone-500">{restaurant.name}</p>
        <h1 className="mt-1 text-xl font-black">متابعة طلبك</h1>
      </header>

      <section
        className="mt-6 rounded-3xl bg-white p-6 text-center shadow-sm ring-1 ring-stone-200"
        aria-live="polite"
      >
        <p className="text-sm font-bold text-stone-500">رقم طلبك</p>
        <p className="mt-1 text-8xl leading-none font-black tracking-tight tabular-nums">
          {formatNumber(order.number)}
        </p>
        {gone ? (
          <StatusLine tone="stone" text="انتهت صلاحية هذا الطلب" />
        ) : (
          <>
            <StatusLine {...describeStatus(order)} />
            {now !== null && !closed && (
              <p className="mt-1 text-sm text-stone-500">
                {order.status === "ready" && order.readyAt
                  ? `جاهز ${formatElapsed(order.readyAt, now)}`
                  : `طُلب ${formatElapsed(order.createdAt, now)}`}
              </p>
            )}
            <Steps status={order.status} />
          </>
        )}
      </section>

      {!closed && (
        <AlertSetup
          armed={armed}
          pushState={pushState}
          support={support}
          pushAvailable={Boolean(vapidPublicKey)}
          onArm={arm}
          onTest={() => {
            unlockAudio();
            playChime();
            vibrate();
          }}
        />
      )}

      {order.status === "ready" && order.acknowledged && (
        <p className="mt-5 rounded-2xl bg-emerald-50 p-4 text-center font-bold text-emerald-800 ring-1 ring-emerald-200">
          بانتظارك عند الكاونتر، أظهر رقم طلبك للموظف.
        </p>
      )}

      <div className="mt-auto pt-8 text-center">
        <Link
          href={`/${restaurant.slug}`}
          target="_blank"
          className="inline-block rounded-full bg-stone-100 px-5 py-2.5 text-sm font-bold text-stone-700 hover:bg-stone-200"
        >
          تصفّح المنيو أثناء الانتظار
        </Link>
        {!closed && <ConnectionNote state={link} />}
      </div>

      {ringing && <ReadyOverlay number={order.number} onAcknowledge={acknowledge} />}
    </main>
  );
}

function describeStatus(order: CustomerOrder): { tone: Tone; text: string } {
  switch (order.status) {
    case "preparing":
      return { tone: "amber", text: "قيد التحضير" };
    case "ready":
      return { tone: "emerald", text: "جاهز للاستلام" };
    case "collected":
      return { tone: "stone", text: "تم الاستلام، بالعافية" };
    case "cancelled":
      return { tone: "red", text: "أُلغي هذا الطلب، راجع الكاشير" };
  }
}

type Tone = "amber" | "emerald" | "stone" | "red";

const toneClasses: Record<Tone, string> = {
  amber: "bg-amber-100 text-amber-800",
  emerald: "bg-emerald-100 text-emerald-800",
  stone: "bg-stone-100 text-stone-700",
  red: "bg-red-100 text-red-700",
};

function StatusLine({ tone, text }: { tone: Tone; text: string }) {
  return (
    <p className={`mt-4 inline-flex items-center gap-2 rounded-full px-4 py-1.5 font-bold ${toneClasses[tone]}`}>
      {tone === "amber" && (
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full rounded-full bg-amber-500 opacity-75 motion-safe:animate-ping" />
          <span className="relative inline-flex size-2.5 rounded-full bg-amber-500" />
        </span>
      )}
      {text}
    </p>
  );
}

function Steps({ status }: { status: CustomerOrder["status"] }) {
  if (status === "cancelled") return null;
  const reached = status === "preparing" ? 1 : 2;
  const steps = ["استلمنا طلبك", "قيد التحضير", "جاهز"];
  return (
    <ol className="mt-6 grid grid-cols-3 gap-2 text-xs font-bold">
      {steps.map((label, index) => {
        const highlight = index <= reached;
        const inProgress = status === "preparing" && index === reached;
        return (
          <li key={label} className="flex flex-col items-center gap-2">
            <span
              className={`h-1.5 w-full rounded-full ${
                highlight ? (status === "preparing" ? "bg-amber-500" : "bg-emerald-500") : "bg-stone-200"
              } ${inProgress ? "motion-safe:animate-pulse" : ""}`}
            />
            <span className={highlight ? "text-stone-900" : "text-stone-400"}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function AlertSetup({
  armed,
  pushState,
  support,
  pushAvailable,
  onArm,
  onTest,
}: {
  armed: boolean;
  pushState: PushState;
  support: PushSupport | null;
  pushAvailable: boolean;
  onArm: () => void;
  onTest: () => void;
}) {
  if (!armed) {
    return (
      <section className="mt-5 rounded-3xl bg-amber-50 p-5 ring-1 ring-amber-200">
        <p className="font-black text-amber-900">لا تنتظر عند الكاونتر</p>
        <p className="mt-1 text-sm text-amber-900/80">
          فعّل التنبيه وسيرن هاتفك ويهتز فور جهوزية طلبك.
        </p>
        <button
          type="button"
          onClick={onArm}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 py-4 text-lg font-black text-white shadow-sm active:scale-[0.98] motion-safe:transition"
        >
          <BellIcon className="size-6" />
          فعّل التنبيه
        </button>
        {support === "ios-install" && <IosInstallHint />}
      </section>
    );
  }

  const pushRow = (() => {
    if (!pushAvailable || support === "unsupported") {
      return { ok: false, text: "الإشعارات غير متاحة على هذا المتصفح، أبقِ الصفحة مفتوحة" };
    }
    if (support === "ios-install") {
      return { ok: false, text: "للتنبيه والهاتف مقفل أضف الصفحة إلى الشاشة الرئيسية" };
    }
    switch (pushState) {
      case "subscribed":
        return { ok: true, text: "إشعار حتى لو أغلقت الصفحة" };
      case "working":
        return { ok: false, text: "جارٍ تفعيل الإشعارات…" };
      case "denied":
        return { ok: false, text: "الإشعارات محظورة من إعدادات المتصفح، أبقِ الصفحة مفتوحة" };
      default:
        return { ok: false, text: "تعذّر تفعيل الإشعارات، أبقِ الصفحة مفتوحة" };
    }
  })();

  return (
    <section className="mt-5 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
      <p className="flex items-center gap-2 font-black text-emerald-700">
        <CheckIcon className="size-5" />
        التنبيه مفعّل
      </p>
      <ul className="mt-3 space-y-2 text-sm">
        <Row ok text="صوت واهتزاز والصفحة مفتوحة" />
        <Row ok text="الشاشة تبقى مضاءة" />
        <Row ok={pushRow.ok} text={pushRow.text} />
      </ul>
      {support === "ios-install" && <IosInstallHint />}
      <button
        type="button"
        onClick={onTest}
        className="mt-4 text-sm font-bold text-accent underline underline-offset-4"
      >
        جرّب صوت التنبيه
      </button>
    </section>
  );
}

function Row({ ok, text }: { ok: boolean; text: string }) {
  return (
    <li className={`flex items-start gap-2 ${ok ? "text-stone-700" : "text-amber-800"}`}>
      <span
        className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${
          ok ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
        }`}
      >
        {ok ? <CheckIcon className="size-3.5" /> : <span className="text-xs font-black">!</span>}
      </span>
      {text}
    </li>
  );
}

function IosInstallHint() {
  return (
    <div className="mt-4 rounded-2xl bg-white/70 p-4 text-sm ring-1 ring-stone-200">
      <p className="font-bold text-stone-800">على الآيفون، ليصلك التنبيه والهاتف مقفل:</p>
      <ol className="mt-2 space-y-2 text-stone-700">
        <li className="flex items-center gap-2">
          <span className="font-black">١.</span> اضغط زر المشاركة
          <ShareIcon className="size-5 text-sky-600" />
        </li>
        <li className="flex items-center gap-2">
          <span className="font-black">٢.</span> اختر «إضافة إلى الشاشة الرئيسية»
          <PlusSquareIcon className="size-5 text-stone-600" />
        </li>
        <li className="flex items-center gap-2">
          <span className="font-black">٣.</span> افتحها من أيقونتها ثم فعّل التنبيه
        </li>
      </ol>
      <p className="mt-2 text-xs text-stone-500">أو أبقِ هذه الصفحة مفتوحة وسيرن الهاتف عند الجهوزية.</p>
    </div>
  );
}

function ConnectionNote({ state }: { state: ReturnType<typeof useEventStream> }) {
  if (state === "live") {
    return (
      <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-stone-400">
        <span className="size-1.5 rounded-full bg-emerald-500" />
        تحديث مباشر
      </p>
    );
  }
  return (
    <p className="mt-4 flex items-center justify-center gap-1.5 text-xs font-bold text-amber-700" role="status">
      <WifiOffIcon className="size-4" />
      جارٍ إعادة الاتصال…
    </p>
  );
}

function ReadyOverlay({ number, onAcknowledge }: { number: number; onAcknowledge: () => void }) {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="ready-title"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-emerald-600 p-8 text-center text-white motion-safe:animate-[ready-flash_1.3s_ease-in-out_infinite]"
    >
      <BellIcon className="size-20 motion-safe:animate-[bell-ring_1s_ease-in-out_infinite]" />
      <h2 id="ready-title" className="mt-6 text-4xl font-black">
        طلبك جاهز!
      </h2>
      <p className="mt-4 text-9xl leading-none font-black tabular-nums">{formatNumber(number)}</p>
      <p className="mt-6 text-lg font-bold text-white/90">تفضّل إلى الكاونتر لاستلامه</p>
      <button
        type="button"
        onClick={onAcknowledge}
        autoFocus
        className="mt-10 w-full max-w-xs rounded-2xl bg-white px-6 py-5 text-xl font-black text-emerald-700 shadow-lg active:scale-[0.98] motion-safe:transition"
      >
        وصلت، أوقف التنبيه
      </button>
    </div>
  );
}

/** يبقي الشاشة مضاءة ما دام الزبون ينتظر، ويعيد الطلب كلما عادت الصفحة للواجهة. */
function useScreenWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
      try {
        sentinel = await navigator.wakeLock.request("screen");
        if (disposed) void sentinel.release();
      } catch {}
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release();
    };
  }, [active]);
}
