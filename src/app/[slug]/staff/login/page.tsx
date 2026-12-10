import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { isStaffLoginConfigured } from "@/lib/auth";
import { getRestaurant, getRestaurantSlugs } from "@/lib/menu";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "دخول الموظفين", robots: { index: false, follow: false } };

export async function generateStaticParams() {
  return (await getRestaurantSlugs()).map((slug) => ({ slug }));
}

export default function LoginPage({ params }: PageProps<"/[slug]/staff/login">) {
  return (
    <Suspense fallback={<main className="flex-1" aria-busy="true" />}>
      <Login params={params} />
    </Suspense>
  );
}

async function Login({ params }: { params: PageProps<"/[slug]/staff/login">["params"] }) {
  const { slug } = await params;
  const restaurant = await getRestaurant(slug);
  if (!restaurant) notFound();

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-12">
      <p className="text-center text-sm font-bold text-stone-500">{restaurant.name}</p>
      <h1 className="mt-1 text-center text-2xl font-black">لوحة الطلبات</h1>
      <Suspense fallback={<div className="mt-8 h-36" />}>
        <LoginGate slug={slug} />
      </Suspense>
    </main>
  );
}

/** يُقرأ إعداد كلمة السر وقت الطلب لا وقت البناء، كي يسري تغيير متغيرات البيئة بإعادة التشغيل فقط. */
async function LoginGate({ slug }: { slug: string }) {
  await connection();
  if (isStaffLoginConfigured(slug)) return <LoginForm slug={slug} />;
  return (
    <p className="mt-8 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
      لم تُضبط كلمة سر لهذا المطعم. أضفها في متغير البيئة <code dir="ltr">STAFF_PASSWORDS</code> ثم أعد
      تشغيل الخادم.
    </p>
  );
}
