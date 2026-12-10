import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getRestaurant, getRestaurantSlugs } from "@/lib/menu";
import { getStaffBoard } from "@/lib/orders";
import { isPushConfigured } from "@/lib/push";
import { isStaff, publicBaseUrl } from "@/lib/server";
import { StaffBoard } from "./StaffBoard";

export const metadata: Metadata = { title: "لوحة الطلبات", robots: { index: false, follow: false } };

export async function generateStaticParams() {
  return (await getRestaurantSlugs()).map((slug) => ({ slug }));
}

export default function StaffPage({ params }: PageProps<"/[slug]/staff">) {
  return (
    <Suspense fallback={<BoardSkeleton />}>
      <StaffLoader params={params} />
    </Suspense>
  );
}

async function StaffLoader({ params }: { params: PageProps<"/[slug]/staff">["params"] }) {
  const { slug } = await params;
  await connection();
  const restaurant = await getRestaurant(slug);
  if (!restaurant) notFound();
  if (!(await isStaff(slug))) redirect(`/${slug}/staff/login`);
  const baseUrl = await publicBaseUrl();

  return (
    <StaffBoard
      slug={slug}
      restaurantName={restaurant.name}
      initial={getStaffBoard(slug)}
      baseUrl={baseUrl}
      pushConfigured={isPushConfigured()}
    />
  );
}

function BoardSkeleton() {
  return (
    <main className="grid flex-1 gap-4 p-4 lg:grid-cols-[1fr_1fr_18rem]" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-96 rounded-3xl bg-stone-100 motion-safe:animate-pulse" />
      ))}
    </main>
  );
}
