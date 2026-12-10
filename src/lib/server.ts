import { cookies, headers } from "next/headers";
import { sessionCookieName, verifySessionValue } from "./auth";

export async function isStaff(slug: string): Promise<boolean> {
  const store = await cookies();
  return verifySessionValue(slug, store.get(sessionCookieName(slug))?.value);
}

/** الأصل الذي يُطبع في QR. PUBLIC_BASE_URL أولاً كي لا يُطبع localhost خلف وكيل عكسي. */
export async function publicBaseUrl(): Promise<string> {
  const configured = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "localhost:3000";
  const proto = list.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`;
}

export async function clientKey(): Promise<string> {
  const list = await headers();
  return list.get("x-forwarded-for")?.split(",")[0].trim() || list.get("x-real-ip") || "local";
}

/**
 * يرسل الحالة عبر Server-Sent Events: يعيد إرسال اللقطة كاملة عند كل تغيير،
 * مع نبضة دورية تبقي الاتصال حياً خلف الوكلاء والشبكات المتنقلة.
 */
export function eventStream(
  request: Request,
  setup: (send: (event: string, data: unknown) => void) => () => void,
): Response {
  const encoder = new TextEncoder();
  let teardown = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let unsubscribe = () => {};
      const heartbeat = setInterval(() => write(": ping\n\n"), 20_000);

      function close() {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {}
      }

      function write(chunk: string) {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          close();
        }
      }

      teardown = close;
      write("retry: 3000\n\n");
      // لا تُعاد لقطة مطابقة لما أُرسل للتو، فتنبيهات التغيير العامة لا تُغرق الشبكة.
      const lastSent = new Map<string, string>();
      unsubscribe = setup((event, data) => {
        const json = JSON.stringify(data);
        if (lastSent.get(event) === json) return;
        lastSent.set(event, json);
        write(`event: ${event}\ndata: ${json}\n\n`);
      });
      if (request.signal.aborted) close();
      else request.signal.addEventListener("abort", close, { once: true });
    },
    cancel() {
      teardown();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
