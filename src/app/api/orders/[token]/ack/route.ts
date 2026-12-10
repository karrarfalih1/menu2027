import { acknowledgeOrder, toCustomerOrder } from "@/lib/orders";

export async function POST(_request: Request, ctx: RouteContext<"/api/orders/[token]/ack">) {
  const order = acknowledgeOrder((await ctx.params).token);
  if (!order) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(toCustomerOrder(order));
}
