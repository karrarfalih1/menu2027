import { onOrderChange, trackPresence } from "@/lib/events";
import { getOrder, markSeen, toCustomerOrder } from "@/lib/orders";
import { eventStream } from "@/lib/server";

export async function GET(request: Request, ctx: RouteContext<"/api/orders/[token]/events">) {
  const { token } = await ctx.params;
  const order = getOrder(token);
  if (!order) return Response.json({ error: "not_found" }, { status: 404 });

  return eventStream(request, (send) => {
    const push = () => {
      const current = getOrder(token);
      send(current ? "order" : "gone", current ? toCustomerOrder(current) : null);
    };
    markSeen(token);
    const untrack = trackPresence(order.restaurantSlug, token);
    const unsubscribe = onOrderChange(token, push);
    push();
    return () => {
      unsubscribe();
      untrack();
      markSeen(token);
    };
  });
}
