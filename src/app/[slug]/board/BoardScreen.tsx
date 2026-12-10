"use client";

import { useEffect, useRef, useState } from "react";
import { WifiOffIcon } from "@/components/icons";
import { playChime, unlockAudio } from "@/lib/alarm";
import { formatNumber } from "@/lib/format";
import { useEventStream } from "@/lib/live";
import type { PublicBoard } from "@/lib/orders";

export function BoardScreen({ slug, restaurantName }: { slug: string; restaurantName: string }) {
  const [board, setBoard] = useState<PublicBoard | null>(null);
  const [started, setStarted] = useState(false);
  const announced = useRef<Set<number> | null>(null);

  const link = useEventStream(`/api/board/${slug}/events`, {
    board: (data) => setBoard(data as PublicBoard),
  });

  // نغمة واحدة لكل رقم يصبح جاهزاً؛ الأرقام الموجودة عند فتح الشاشة لا تُعلن.
  useEffect(() => {
    if (!board) return;
    const current = new Set(board.ready.map((r) => r.number));
    const previous = announced.current;
    announced.current = current;
    if (started && previous && [...current].some((n) => !previous.has(n))) playChime();
  }, [board, started]);

  useEffect(() => {
    if (!started || !("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        sentinel = await navigator.wakeLock.request("screen");
      } catch {}
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release();
    };
  }, [started]);

  function start() {
    unlockAudio();
    setStarted(true);
    void document.documentElement.requestFullscreen?.().catch(() => {});
  }

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-stone-950 text-white">
      <header className="flex items-center justify-between px-[3vw] py-[2vh]">
        <h1 className="text-[2.6vw] font-black">{restaurantName}</h1>
        {link !== "live" && (
          <p className="flex items-center gap-2 text-[1.2vw] font-bold text-amber-400" role="status">
            <WifiOffIcon className="size-[1.6vw]" />
            جارٍ إعادة الاتصال
          </p>
        )}
      </header>

      <main className="grid flex-1 grid-cols-[2fr_3fr] gap-[2vw] px-[3vw] pb-[3vh]">
        <section className="rounded-[2vw] bg-stone-900 p-[2vw]">
          <h2 className="text-[2.2vw] font-black text-amber-400">قيد التحضير</h2>
          <ul className="mt-[2vh] flex flex-wrap content-start gap-[1.2vw]">
            {board?.preparing.map((number) => (
              <li key={number} className="min-w-[7vw] rounded-[1vw] bg-stone-800 px-[1.2vw] py-[0.6vw] text-center text-[3.6vw] font-black text-stone-300 tabular-nums">
                {formatNumber(number)}
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-[2vw] bg-emerald-950 p-[2vw] ring-2 ring-emerald-500/40">
          <h2 className="text-[2.2vw] font-black text-emerald-400">جاهز، تفضّل بالاستلام</h2>
          <ul className="mt-[2vh] flex flex-wrap content-start gap-[1.5vw]">
            {board?.ready.map(({ number }, index) => (
              <li
                key={number}
                className={`min-w-[10vw] rounded-[1.2vw] px-[1.6vw] py-[0.8vw] text-center font-black tabular-nums motion-safe:animate-[pop-in_0.35s_ease-out] ${
                  index === 0 ? "bg-emerald-500 text-[6.5vw] text-emerald-950" : "bg-emerald-800 text-[5vw]"
                }`}
              >
                {formatNumber(number)}
              </li>
            ))}
          </ul>
        </section>
      </main>

      {!started && (
        <button
          type="button"
          onClick={start}
          className="fixed inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-stone-950/90 text-[2.4vw] font-black"
        >
          اضغط لتشغيل الشاشة
          <span className="text-[1.3vw] font-bold text-stone-400">
            يفعّل الصوت عند جهوزية كل طلب، ويملأ الشاشة، ويبقيها مضاءة
          </span>
        </button>
      )}
    </div>
  );
}
