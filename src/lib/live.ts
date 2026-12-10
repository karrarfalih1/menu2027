"use client";

import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";

export type LinkState = "connecting" | "live" | "offline";

const MAX_BACKOFF_MS = 30_000;
const FALLBACK_POLL_MS = 15_000;

/**
 * اشتراك SSE صامد أمام الشبكات المتنقلة: يعيد الاتصال بتأخير متزايد، ويعيد المزامنة
 * فور عودة الصفحة للواجهة أو عودة الإنترنت، ويستطلع دورياً ما دام البث منقطعاً.
 */
export function useEventStream(
  url: string | null,
  events: Record<string, (data: unknown) => void>,
  resync?: () => void | Promise<void>,
): LinkState {
  const [state, setState] = useState<LinkState>("connecting");
  const dispatch = useEffectEvent((event: string, data: unknown) => events[event]?.(data));
  const sync = useEffectEvent(() => resync?.());

  useEffect(() => {
    if (!url) return;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let live = false;
    let disposed = false;

    const connect = () => {
      clearTimeout(retryTimer);
      source?.close();
      source = new EventSource(url);
      source.onopen = () => {
        attempt = 0;
        live = true;
        setState("live");
      };
      source.onerror = () => {
        live = false;
        if (disposed) return;
        if (source?.readyState === EventSource.CLOSED) {
          setState("offline");
          retryTimer = setTimeout(connect, Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt++));
        } else {
          setState("connecting");
        }
      };
      for (const name of Object.keys(events)) {
        source.addEventListener(name, (message) => {
          try {
            dispatch(name, JSON.parse((message as MessageEvent<string>).data));
          } catch {}
        });
      }
    };

    const revive = () => {
      if (document.visibilityState !== "visible") return;
      sync();
      if (!live) {
        attempt = 0;
        connect();
      }
    };

    connect();
    const poll = setInterval(() => {
      if (!live) sync();
    }, FALLBACK_POLL_MS);
    document.addEventListener("visibilitychange", revive);
    window.addEventListener("online", revive);
    window.addEventListener("pageshow", revive);

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      clearInterval(poll);
      source?.close();
      document.removeEventListener("visibilitychange", revive);
      window.removeEventListener("online", revive);
      window.removeEventListener("pageshow", revive);
    };
    // أسماء الأحداث ثابتة لكل مستدعٍ؛ إعادة الاشتراك تتبع الرابط فقط.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  return state;
}

function subscribeClock(intervalMs: number) {
  return (notify: () => void) => {
    const timer = setInterval(notify, intervalMs);
    return () => clearInterval(timer);
  };
}

const clocks = new Map<number, (notify: () => void) => () => void>();

/** الوقت الحالي مقرَّباً لدقة intervalMs؛ null أثناء التصيير على الخادم لتفادي اختلاف الترطيب. */
export function useNow(intervalMs = 15_000): number | null {
  let subscribe = clocks.get(intervalMs);
  if (!subscribe) clocks.set(intervalMs, (subscribe = subscribeClock(intervalMs)));
  return useSyncExternalStore(
    subscribe,
    () => Math.floor(Date.now() / intervalMs) * intervalMs,
    () => null,
  );
}
