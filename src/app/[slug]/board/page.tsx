import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getRestaurant, getRestaurantSlugs } from "@/lib/menu";
import { BoardScreen } from "./BoardScreen";

export const metadata: Metadata = { title: "شاشة الطلبات", robots: { index: false, follow: false } };

export async function generateStaticParams() {
  return (await getRestaurantSlugs()).map((slug) => ({ slug }));
}

export default function BoardPage({ params }: PageProps<"/[slug]/board">) {
  return (
    <Suspense fallback={<div className="min-h-dvh flex-1 bg-stone-950" aria-busy="true" />}>
      <Board params={params} />
    </Suspense>
  );
}

async function Board({ params }: { params: PageProps<"/[slug]/board">["params"] }) {
  const { slug } = await params;
  const restaurant = await getRestaurant(slug);
  if (!restaurant) notFound();
  return <BoardScreen slug={slug} restaurantName={restaurant.name} />;
}
