import { getRestaurant } from "@/lib/menu";
import { getOrder } from "@/lib/orders";

/** manifest لكل طلب: إن أُضيفت الصفحة للشاشة الرئيسية في الآيفون تُفتح على هذا الطلب نفسه. */
export async function GET(_request: Request, ctx: RouteContext<"/p/[token]/manifest.webmanifest">) {
  const order = getOrder((await ctx.params).token);
  if (!order) return Response.json({ error: "not_found" }, { status: 404 });
  const restaurant = await getRestaurant(order.restaurantSlug);
  const url = `/p/${order.token}`;

  return Response.json(
    {
      id: url,
      name: restaurant ? `طلبي من ${restaurant.name}` : "طلبي",
      short_name: "طلبي",
      start_url: url,
      scope: "/",
      display: "standalone",
      dir: "rtl",
      lang: "ar",
      background_color: "#fafaf9",
      theme_color: "#fafaf9",
      icons: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" } },
  );
}
