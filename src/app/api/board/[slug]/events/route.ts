import { onRestaurantChange } from "@/lib/events";
import { getRestaurant } from "@/lib/menu";
import { getPublicBoard } from "@/lib/orders";
import { eventStream } from "@/lib/server";

export async function GET(request: Request, ctx: RouteContext<"/api/board/[slug]/events">) {
  const { slug } = await ctx.params;
  if (!(await getRestaurant(slug))) return Response.json({ error: "not_found" }, { status: 404 });

  return eventStream(request, (send) => {
    const push = () => send("board", getPublicBoard(slug));
    const unsubscribe = onRestaurantChange(slug, push);
    push();
    return unsubscribe;
  });
}
