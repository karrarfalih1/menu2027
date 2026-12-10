import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getRestaurant } from "@/lib/menu";
import { getOrder, toCustomerOrder } from "@/lib/orders";
import { OrderTracker } from "./OrderTracker";

export async function generateMetadata({ params }: PageProps<"/p/[token]">): Promise<Metadata> {
  const { token } = await params;
  return {
    title: "متابعة طلبك",
    manifest: `/p/${token}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: "طلبي", statusBarStyle: "default" },
    icons: { apple: "/icons/icon-180.png" },
    robots: { index: false, follow: false },
  };
}

export default function OrderPage({ params }: PageProps<"/p/[token]">) {
  return (
    <Suspense fallback={<TrackerSkeleton />}>
      <OrderLoader params={params} />
    </Suspense>
  );
}

async function OrderLoader({ params }: { params: PageProps<"/p/[token]">["params"] }) {
  const { token } = await params;
  await connection();
  const order = getOrder(token);
  const restaurant = order ? await getRestaurant(order.restaurantSlug) : null;
  if (!order || !restaurant) return <ExpiredOrder />;

  return (
    <OrderTracker
      initial={toCustomerOrder(order)}
      restaurant={{ name: restaurant.name, slug: restaurant.slug }}
      vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null}
    />
  );
}

function TrackerSkeleton() {
  return (
    <main className="mx-auto w-full max-w-md px-5 pt-8" aria-busy="true">
      <div className="mx-auto h-4 w-24 rounded bg-stone-200 motion-safe:animate-pulse" />
      <div className="mt-6 h-64 rounded-3xl bg-white ring-1 ring-stone-200 motion-safe:animate-pulse" />
      <div className="mt-5 h-40 rounded-3xl bg-white ring-1 ring-stone-200 motion-safe:animate-pulse" />
    </main>
  );
}

function ExpiredOrder() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 text-center">
      <p className="text-5xl">🧾</p>
      <h1 className="mt-4 text-2xl font-black">هذا الطلب غير موجود</h1>
      <p className="mt-2 text-stone-500">
        ربما انتهت صلاحية الرابط أو أُغلق الطلب. إن كنت تنتظر طلباً، اطلب من الكاشير رمزاً جديداً.
      </p>
      <Link href="/" className="mt-6 rounded-full bg-stone-100 px-5 py-2.5 font-bold hover:bg-stone-200">
        المنيو
      </Link>
    </main>
  );
}
