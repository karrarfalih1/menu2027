import { createHash, timingSafeEqual } from "node:crypto";
import { runTick } from "@/lib/scheduler";

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(secret));
}

/** يستدعيه Cron الاستضافة كل دقيقة: يوقظ التطبيق ويرسل التذكيرات المستحقة. */
export async function GET(request: Request) {
  if (!authorized(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const result = await runTick();
  return Response.json({ ok: true, pid: process.pid, ...result }, { headers: { "Cache-Control": "no-store" } });
}
