import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formatPrice, getRestaurant, getRestaurantSlugs } from "@/lib/menu";

export async function generateStaticParams() {
  return (await getRestaurantSlugs()).map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/[slug]">): Promise<Metadata> {
  const restaurant = await getRestaurant((await params).slug);
  return { title: restaurant ? `منيو ${restaurant.name}` : "المنيو" };
}

export default function MenuPage({ params }: PageProps<"/[slug]">) {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-2xl flex-1" aria-busy="true" />}>
      <Menu params={params} />
    </Suspense>
  );
}

async function Menu({ params }: { params: PageProps<"/[slug]">["params"] }) {
  const restaurant = await getRestaurant((await params).slug);
  if (!restaurant) notFound();

  return (
    <main className="mx-auto w-full max-w-2xl pb-16">
      <header className="px-5 pt-10 pb-6 text-center">
        <h1 className="text-3xl font-black">{restaurant.name}</h1>
        {restaurant.tagline && (
          <p className="mt-1 text-stone-500">{restaurant.tagline}</p>
        )}
      </header>

      <nav className="sticky top-0 z-10 flex gap-2 overflow-x-auto border-b border-stone-200 bg-background/95 px-4 py-3 backdrop-blur">
        {restaurant.categories.map((c) => (
          <a
            key={c.id}
            href={`#${c.id}`}
            className="shrink-0 rounded-full bg-stone-100 px-4 py-1.5 text-sm font-bold hover:bg-stone-200"
          >
            {c.name}
          </a>
        ))}
      </nav>

      {restaurant.categories.map((c) => (
        <section key={c.id} id={c.id} className="scroll-mt-16 px-4 pt-8">
          <h2 className="mb-3 text-xl font-black">{c.name}</h2>
          <ul className="divide-y divide-stone-200 rounded-2xl bg-white shadow-sm">
            {c.items.map((item) => {
              const soldOut = item.available === false;
              return (
                <li
                  key={item.id}
                  className={`flex items-start justify-between gap-4 p-4 ${soldOut ? "opacity-50" : ""}`}
                >
                  <div>
                    <p className="font-bold">{item.name}</p>
                    {item.description && (
                      <p className="text-sm text-stone-500">{item.description}</p>
                    )}
                    {soldOut && (
                      <p className="text-xs font-bold text-red-600">غير متوفر حالياً</p>
                    )}
                  </div>
                  <p className="shrink-0 font-black text-accent">
                    {formatPrice(item.price, restaurant.currency)}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </main>
  );
}
