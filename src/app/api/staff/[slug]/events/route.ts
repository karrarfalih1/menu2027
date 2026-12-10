import { onRestaurantChange } from "@/lib/events";
import { getStaffBoard } from "@/lib/orders";
import { eventStream, isStaff } from "@/lib/server";

export async function GET(request: Request, ctx: RouteContext<"/api/staff/[slug]/events">) {
  const { slug } = await ctx.params;
  if (!(await isStaff(slug))) return Response.json({ error: "unauthorized" }, { status: 401 });

  return eventStream(request, (send) => {
    const push = () => send("board", getStaffBoard(slug));
    const unsubscribe = onRestaurantChange(slug, push);
    push();
    return unsubscribe;
  });
}
