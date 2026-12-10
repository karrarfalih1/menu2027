import { publishChange } from "@/lib/events";
import { getOrder, saveSubscription } from "@/lib/orders";

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

function parseSubscription(body: unknown) {
  if (typeof body !== "object" || body === null) return null;
  const { endpoint, keys } = body as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof endpoint !== "string" || endpoint.length > 2048) return null;
  try {
    if (new URL(endpoint).protocol !== "https:") return null;
  } catch {
    return null;
  }
  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  if (typeof p256dh !== "string" || p256dh.length > 200 || !BASE64URL.test(p256dh)) return null;
  if (typeof auth !== "string" || auth.length > 100 || !BASE64URL.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

export async function POST(request: Request, ctx: RouteContext<"/api/orders/[token]/subscribe">) {
  const order = getOrder((await ctx.params).token);
  if (!order) return Response.json({ error: "not_found" }, { status: 404 });
  if (order.status === "collected" || order.status === "cancelled") {
    return Response.json({ error: "closed" }, { status: 409 });
  }

  const subscription = parseSubscription(await request.json().catch(() => null));
  if (!subscription) return Response.json({ error: "invalid_subscription" }, { status: 400 });

  saveSubscription(order.token, subscription);
  publishChange(order.restaurantSlug, order.token);
  return new Response(null, { status: 204 });
}
