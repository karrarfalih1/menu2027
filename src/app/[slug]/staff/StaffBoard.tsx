"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import {
  BellIcon,
  CheckIcon,
  MonitorIcon,
  PlusIcon,
  PrinterIcon,
  QrIcon,
  SmartphoneIcon,
  UndoIcon,
  WifiOffIcon,
  XIcon,
} from "@/components/icons";
import { QrCode } from "@/components/QrCode";
import { formatElapsed, formatNumber } from "@/lib/format";
import { useEventStream, useNow } from "@/lib/live";
import type { Order, OrderAction, StaffBoard as Board, StaffOrder } from "@/lib/orders";
import { createOrderAction, logoutAction, orderAction, type ActionResult } from "./actions";

type Props = {
  slug: string;
  restaurantName: string;
  initial: Board;
  baseUrl: string;
  pushConfigured: boolean;
};

type Toast = { id: number; text: string; tone: "info" | "error"; undo?: () => void };

const LATE_AFTER_MS = 15 * 60 * 1000;
const UNDO_WINDOW_MS = 5000;

const DONE_MESSAGES: Partial<Record<OrderAction, string>> = {
  ready: "جاهز، نُبّه الزبون",
  collect: "تم الاستلام",
  cancel: "أُلغي الطلب",
  realert: "أُعيد تنبيه الزبون",
};

/** يدمج نتيجة الإجراء محلياً فوراً، والبث المباشر يصحح أي فرق بعد لحظات. */
function mergeOrder(board: Board, order: Order): Board {
  const previous = [...board.active, ...board.recent].find((o) => o.token === order.token);
  const merged: StaffOrder = {
    ...order,
    online: previous?.online ?? false,
    pushEnabled: previous?.pushEnabled ?? false,
  };
  const active = board.active.filter((o) => o.token !== order.token);
  const recent = board.recent.filter((o) => o.token !== order.token);
  if (order.status === "preparing" || order.status === "ready") {
    active.push(merged);
    active.sort((a, b) => a.createdAt - b.createdAt);
  } else {
    recent.unshift(merged);
  }
  return { active, recent };
}

export function StaffBoard({ slug, restaurantName, initial, baseUrl, pushConfigured }: Props) {
  const router = useRouter();
  const [board, setBoard] = useState(initial);
  const [shown, setShown] = useState<Order | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [creating, startCreating] = useTransition();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const now = useNow(15_000);

  const link = useEventStream(`/api/staff/${slug}/events`, {
    board: (data) => setBoard(data as Board),
  });

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (toast: Omit<Toast, "id">) => {
      const id = ++toastId.current;
      setToasts((list) => [...list.slice(-2), { ...toast, id }]);
      setTimeout(() => dismissToast(id), toast.undo ? UNDO_WINDOW_MS : 4000);
    },
    [dismissToast],
  );

  const handleResult = useCallback(
    (result: ActionResult): Order | null => {
      if (result.ok) {
        setBoard((current) => mergeOrder(current, result.order));
        return result.order;
      }
      if (result.unauthorized) router.replace(`/${slug}/staff/login`);
      showToast({ text: result.error, tone: "error" });
      return null;
    },
    [router, showToast, slug],
  );

  // مرجع متزامن لمنع الضغط المزدوج قبل أن تُعاد الواجهة.
  const inFlight = useRef(new Set<string>());

  async function run(order: StaffOrder | Order, action: OrderAction, withUndo = true) {
    if (inFlight.current.has(order.token)) return;
    inFlight.current.add(order.token);
    setBusy(new Set(inFlight.current));
    try {
      const updated = handleResult(await orderAction(slug, order.token, action));
      const message = DONE_MESSAGES[action];
      if (updated && message) {
        const canUndo = withUndo && action !== "realert";
        showToast({
          text: `#${formatNumber(order.number)}: ${message}`,
          tone: "info",
          undo: canUndo ? () => void run(updated, "reopen", false) : undefined,
        });
      }
    } catch {
      showToast({ text: "تعذّر الاتصال بالخادم، حاول مجدداً", tone: "error" });
    } finally {
      inFlight.current.delete(order.token);
      setBusy(new Set(inFlight.current));
    }
  }

  const createOrder = useCallback(() => {
    startCreating(async () => {
      try {
        const order = handleResult(await createOrderAction(slug));
        if (order) setShown(order);
      } catch {
        showToast({ text: "تعذّر إنشاء الطلب، تحقق من الاتصال", tone: "error" });
      }
    });
  }, [handleResult, showToast, slug]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.key === "n" || event.key === "N" || event.key === "ى") && !shown && !creating) {
        event.preventDefault();
        createOrder();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createOrder, creating, shown]);

  const preparing = board.active.filter((o) => o.status === "preparing");
  const ready = board.active.filter((o) => o.status === "ready");
  const shownLive = shown
    ? ([...board.active, ...board.recent].find((o) => o.token === shown.token) ?? shown)
    : null;

  return (
    <div className="flex flex-1 flex-col bg-stone-100">
      <div className="flex flex-1 flex-col print:hidden">
        {link !== "live" && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 bg-red-600 px-4 py-2 text-sm font-bold text-white"
          >
            <WifiOffIcon className="size-4" />
            انقطع الاتصال بالخادم، جارٍ إعادة المحاولة. الطلبات المعروضة قد لا تكون محدّثة.
          </div>
        )}

        <header className="flex flex-wrap items-center gap-3 border-b border-stone-200 bg-white px-4 py-3">
          <div className="me-auto">
            <h1 className="text-lg leading-tight font-black">{restaurantName}</h1>
            <p className="text-xs text-stone-500">لوحة الطلبات</p>
          </div>
          <Link
            href={`/${slug}/board`}
            target="_blank"
            className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold text-stone-600 hover:bg-stone-100"
          >
            <MonitorIcon className="size-4" />
            شاشة العرض
          </Link>
          <form action={logoutAction.bind(null, slug)}>
            <button className="rounded-xl px-3 py-2 text-sm font-bold text-stone-600 hover:bg-stone-100">
              خروج
            </button>
          </form>
          <button
            type="button"
            onClick={createOrder}
            disabled={creating}
            aria-keyshortcuts="N"
            className="flex items-center gap-2 rounded-2xl bg-accent px-6 py-3.5 text-lg font-black text-white shadow-sm hover:brightness-110 active:scale-[0.98] disabled:opacity-60 motion-safe:transition"
          >
            <PlusIcon className="size-6" />
            {creating ? "جارٍ الإنشاء…" : "طلب جديد"}
            <kbd className="hidden rounded bg-white/20 px-1.5 text-xs font-bold lg:inline">N</kbd>
          </button>
        </header>

        <SetupWarnings baseUrl={baseUrl} pushConfigured={pushConfigured} />

        <main className="grid flex-1 items-start gap-4 p-4 lg:grid-cols-[1fr_1fr_18rem]">
          <Column title="قيد التحضير" count={preparing.length} tone="amber">
            {preparing.length === 0 && <Empty text="لا طلبات قيد التحضير" />}
            {preparing.map((order) => (
              <PreparingCard
                key={order.token}
                order={order}
                now={now}
                busy={busy.has(order.token)}
                onReady={() => run(order, "ready")}
                onCancel={() => run(order, "cancel")}
                onShowQr={() => setShown(order)}
              />
            ))}
          </Column>

          <Column title="جاهز بانتظار الاستلام" count={ready.length} tone="emerald">
            {ready.length === 0 && <Empty text="لا طلبات جاهزة" />}
            {ready.map((order) => (
              <ReadyCard
                key={order.token}
                order={order}
                now={now}
                busy={busy.has(order.token)}
                onCollect={() => run(order, "collect")}
                onRealert={() => run(order, "realert")}
                onBack={() => run(order, "reopen", false)}
              />
            ))}
          </Column>

          <Column title="آخر ساعة" count={board.recent.length} tone="stone">
            {board.recent.length === 0 && <Empty text="لا شيء بعد" />}
            <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl bg-white ring-1 ring-stone-200">
              {board.recent.map((order) => (
                <li key={order.token} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="w-12 text-xl font-black tabular-nums">{formatNumber(order.number)}</span>
                  <span
                    className={`me-auto text-sm font-bold ${
                      order.status === "cancelled" ? "text-red-600" : "text-stone-500"
                    }`}
                  >
                    {order.status === "cancelled" ? "ملغى" : "مُستلم"}
                  </span>
                  <button
                    type="button"
                    disabled={busy.has(order.token)}
                    onClick={() => run(order, "reopen", false)}
                    className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-stone-500 hover:bg-stone-100 disabled:opacity-50"
                  >
                    <UndoIcon className="size-3.5" />
                    إرجاع
                  </button>
                </li>
              ))}
            </ul>
          </Column>
        </main>
      </div>

      {shownLive && (
        <OrderTicket
          order={shownLive}
          url={`${baseUrl}/p/${shownLive.token}`}
          restaurantName={restaurantName}
          onClose={() => setShown(null)}
          onCancel={() => {
            void run(shownLive, "cancel");
            setShown(null);
          }}
        />
      )}

      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 print:hidden" aria-live="polite">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto flex min-w-72 items-center gap-4 rounded-2xl px-5 py-3 font-bold text-white shadow-lg motion-safe:animate-[pop-in_0.18s_ease-out] ${
              toast.tone === "error" ? "bg-red-600" : "bg-stone-900"
            }`}
          >
            <span className="me-auto">{toast.text}</span>
            {toast.undo && (
              <button
                type="button"
                onClick={() => {
                  toast.undo?.();
                  dismissToast(toast.id);
                }}
                className="flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1 text-sm hover:bg-white/25"
              >
                <UndoIcon className="size-4" />
                تراجع
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function SetupWarnings({ baseUrl, pushConfigured }: { baseUrl: string; pushConfigured: boolean }) {
  const host = URL.canParse(baseUrl) ? new URL(baseUrl).hostname : null;
  const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  const warnings: string[] = [];
  if (host === null) {
    warnings.push(`قيمة PUBLIC_BASE_URL غير صالحة (${baseUrl})، ورموز QR لن تعمل.`);
  } else if (local) {
    warnings.push(
      "رابط QR يشير إلى هذا الجهاز (localhost) فلن تفتحه هواتف الزبائن. اضبط PUBLIC_BASE_URL على عنوان الموقع.",
    );
  } else if (!baseUrl.startsWith("https://")) {
    warnings.push("الموقع يعمل بلا HTTPS: إشعارات الهاتف المقفل وإبقاء الشاشة مضاءة لن تعمل عند الزبائن.");
  }
  if (!pushConfigured) {
    warnings.push("مفاتيح VAPID غير مضبوطة: لن تصل إشعارات الهاتف المقفل، وسيعمل التنبيه داخل الصفحة فقط.");
  }
  if (warnings.length === 0) return null;
  return (
    <div className="space-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-900">
      {warnings.map((text) => (
        <p key={text}>⚠ {text}</p>
      ))}
    </div>
  );
}

const columnTones = {
  amber: "bg-amber-500",
  emerald: "bg-emerald-500",
  stone: "bg-stone-400",
};

function Column({
  title,
  count,
  tone,
  children,
}: {
  title: string;
  count: number;
  tone: keyof typeof columnTones;
  children: React.ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h2 className="flex items-center gap-2 px-1 font-black text-stone-700">
        <span className={`size-2.5 rounded-full ${columnTones[tone]}`} />
        {title}
        <span className="rounded-full bg-white px-2 text-sm text-stone-500 ring-1 ring-stone-200 tabular-nums">
          {formatNumber(count)}
        </span>
      </h2>
      {children}
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="rounded-2xl border-2 border-dashed border-stone-200 py-10 text-center text-sm font-bold text-stone-400">
      {text}
    </p>
  );
}

function DeviceStatus({ order, urgent }: { order: StaffOrder; urgent?: boolean }) {
  if (order.online) {
    return <Badge className="bg-emerald-50 text-emerald-700" icon={<SmartphoneIcon className="size-3.5" />} text="الزبون يتابع الآن" dot />;
  }
  if (order.pushEnabled) {
    return <Badge className="bg-sky-50 text-sky-700" icon={<BellIcon className="size-3.5" />} text="الإشعارات مفعّلة" />;
  }
  if (order.lastSeenAt) {
    return (
      <Badge
        className="bg-amber-50 text-amber-800"
        icon={<WifiOffIcon className="size-3.5" />}
        text={urgent ? "الزبون غير متصل، نادِ الرقم" : "مسح الرمز، غير متصل الآن"}
      />
    );
  }
  return (
    <Badge
      className={urgent ? "bg-red-50 text-red-700" : "bg-stone-100 text-stone-500"}
      icon={<QrIcon className="size-3.5" />}
      text={urgent ? "لم يُمسح الرمز، نادِ الرقم" : "لم يُمسح الرمز بعد"}
    />
  );
}

function Badge({
  className,
  icon,
  text,
  dot,
}: {
  className: string;
  icon: React.ReactNode;
  text: string;
  dot?: boolean;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${className}`}>
      {dot ? <span className="size-1.5 rounded-full bg-emerald-500 motion-safe:animate-pulse" /> : icon}
      {text}
    </span>
  );
}

function PreparingCard({
  order,
  now,
  busy,
  onReady,
  onCancel,
  onShowQr,
}: {
  order: StaffOrder;
  now: number | null;
  busy: boolean;
  onReady: () => void;
  onCancel: () => void;
  onShowQr: () => void;
}) {
  const late = now !== null && now - order.createdAt > LATE_AFTER_MS;
  return (
    <article
      className={`rounded-2xl bg-white p-4 shadow-sm ring-1 motion-safe:animate-[pop-in_0.2s_ease-out] ${
        late ? "ring-2 ring-amber-400" : "ring-stone-200"
      }`}
    >
      <div className="flex items-start gap-3">
        <p className="text-5xl leading-none font-black tabular-nums">{formatNumber(order.number)}</p>
        <div className="me-auto flex flex-col items-start gap-1.5">
          <p className={`text-sm font-bold ${late ? "text-amber-700" : "text-stone-500"}`}>
            {now !== null ? formatElapsed(order.createdAt, now) : " "}
            {late && " · متأخر"}
          </p>
          <DeviceStatus order={order} />
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onReady}
          disabled={busy}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3.5 text-lg font-black text-white hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50 motion-safe:transition"
        >
          <CheckIcon className="size-5" />
          جاهز
        </button>
        <IconButton label="عرض رمز QR" onClick={onShowQr} disabled={busy}>
          <QrIcon className="size-5" />
        </IconButton>
        <IconButton label="إلغاء الطلب" onClick={onCancel} disabled={busy} danger>
          <XIcon className="size-5" />
        </IconButton>
      </div>
    </article>
  );
}

function ReadyCard({
  order,
  now,
  busy,
  onCollect,
  onRealert,
  onBack,
}: {
  order: StaffOrder;
  now: number | null;
  busy: boolean;
  onCollect: () => void;
  onRealert: () => void;
  onBack: () => void;
}) {
  const acknowledged = order.acknowledgedAt !== null;
  return (
    <article className="rounded-2xl bg-white p-4 shadow-sm ring-2 ring-emerald-400 motion-safe:animate-[pop-in_0.2s_ease-out]">
      <div className="flex items-start gap-3">
        <p className="text-5xl leading-none font-black text-emerald-700 tabular-nums">
          {formatNumber(order.number)}
        </p>
        <div className="me-auto flex flex-col items-start gap-1.5">
          <p className="text-sm font-bold text-stone-500">
            {now !== null && order.readyAt ? `جاهز ${formatElapsed(order.readyAt, now)}` : " "}
          </p>
          {acknowledged ? (
            <Badge className="bg-emerald-50 text-emerald-700" icon={<CheckIcon className="size-3.5" />} text="الزبون رأى التنبيه وهو قادم" />
          ) : (
            <>
              <DeviceStatus order={order} urgent />
              <span className="text-xs text-stone-400">
                نُبّه {formatNumber(order.alertCount)} {order.alertCount === 1 ? "مرة" : "مرات"}
              </span>
            </>
          )}
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onCollect}
          disabled={busy}
          className="flex-1 rounded-xl bg-stone-900 px-4 py-3.5 text-lg font-black text-white hover:bg-stone-800 active:scale-[0.98] disabled:opacity-50 motion-safe:transition"
        >
          تم الاستلام
        </button>
        <IconButton label="نبّه الزبون مجدداً" onClick={onRealert} disabled={busy}>
          <BellIcon className="size-5" />
        </IconButton>
        <IconButton label="إرجاع إلى قيد التحضير" onClick={onBack} disabled={busy}>
          <UndoIcon className="size-5" />
        </IconButton>
      </div>
    </article>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`grid size-[3.25rem] shrink-0 place-items-center rounded-xl ring-1 disabled:opacity-50 ${
        danger
          ? "text-red-600 ring-red-200 hover:bg-red-50"
          : "text-stone-600 ring-stone-200 hover:bg-stone-50"
      }`}
    >
      {children}
    </button>
  );
}

function OrderTicket({
  order,
  url,
  restaurantName,
  onClose,
  onCancel,
}: {
  order: Order;
  url: string;
  restaurantName: string;
  onClose: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <>
      <dialog
        ref={dialog}
        onClose={onClose}
        aria-labelledby="ticket-title"
        className="m-auto w-[min(92vw,26rem)] rounded-3xl bg-white p-0 text-center text-foreground shadow-2xl backdrop:bg-stone-900/60 print:hidden"
      >
        <div className="p-6">
          <p className="text-sm font-bold text-stone-500" id="ticket-title">
            طلب رقم
          </p>
          <p className="text-7xl leading-none font-black tabular-nums">{formatNumber(order.number)}</p>
          <div className="mx-auto mt-5 w-64 max-w-full">
            <QrCode value={url} className="w-full" />
          </div>
          <p className="mt-3 text-sm font-bold text-stone-600">
            وجّه الشاشة للزبون ليمسح الرمز بكاميرا هاتفه
          </p>
          <p dir="ltr" className="mt-1 truncate text-xs text-stone-400 select-all">
            {url}
          </p>
          <div className="mt-6 flex gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 font-bold ring-1 ring-stone-300 hover:bg-stone-50"
            >
              <PrinterIcon className="size-5" />
              طباعة الوصل
            </button>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              autoFocus
              className="flex-1 rounded-xl bg-stone-900 px-4 py-3 font-black text-white hover:bg-stone-800"
            >
              تم
            </button>
          </div>
          {order.status === "preparing" && (
            <button
              type="button"
              onClick={onCancel}
              className="mt-4 text-sm font-bold text-red-600 hover:underline"
            >
              إلغاء هذا الطلب
            </button>
          )}
        </div>
      </dialog>

      <div className="hidden text-center text-black print:block">
        <p className="text-base font-bold">{restaurantName}</p>
        <p className="mt-2 text-sm">رقم طلبك</p>
        <p className="text-6xl leading-none font-black">{formatNumber(order.number)}</p>
        <div className="mx-auto mt-3 w-48">
          <QrCode value={url} className="w-full" />
        </div>
        <p className="mt-2 text-sm font-bold">امسح الرمز ليرن هاتفك عند جهوزية طلبك</p>
        <p className="mt-1 text-xs">
          {new Intl.DateTimeFormat("ar-IQ", { dateStyle: "short", timeStyle: "short" }).format(order.createdAt)}
        </p>
      </div>
    </>
  );
}
