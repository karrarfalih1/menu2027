import { getOrder, toCustomerOrder } from "@/lib/orders";

export async function GET(_request: Request, ctx: RouteContext<"/api/orders/[token]">) {
  const order = getOrder((await ctx.params).token);
  if (!order) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(toCustomerOrder(order), { headers: { "Cache-Control": "no-store" } });
}
