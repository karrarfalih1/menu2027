"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import {
  clearFailedLogins,
  createSessionValue,
  loginLockedFor,
  recordFailedLogin,
  SESSION_MAX_AGE,
  sessionCookieName,
  verifyStaffPassword,
} from "@/lib/auth";
import { getRestaurant } from "@/lib/menu";
import {
  applyOrderAction,
  createOrder,
  OrderError,
  type Order,
  type OrderAction,
} from "@/lib/orders";
import { notifyReady } from "@/lib/push";
import { clientKey, isStaff, publicBaseUrl } from "@/lib/server";

export type ActionResult =
  | { ok: true; order: Order }
  | { ok: false; error: string; unauthorized?: boolean };

const ACTIONS: readonly OrderAction[] = ["ready", "collect", "cancel", "reopen", "realert"];

const unauthorized: ActionResult = {
  ok: false,
  error: "انتهت الجلسة، سجّل الدخول من جديد",
  unauthorized: true,
};

export async function createOrderAction(slug: string): Promise<ActionResult> {
  if (!(await isStaff(slug))) return unauthorized;
  const restaurant = await getRestaurant(slug);
  if (!restaurant) return { ok: false, error: "المطعم غير موجود" };
  return { ok: true, order: createOrder(slug, restaurant.timeZone) };
}

export async function orderAction(
  slug: string,
  token: string,
  action: OrderAction,
): Promise<ActionResult> {
  if (!(await isStaff(slug))) return unauthorized;
  if (typeof token !== "string" || !ACTIONS.includes(action)) {
    return { ok: false, error: "طلب غير صالح" };
  }
  try {
    const order = applyOrderAction(slug, token, action);
    if (action === "ready" || action === "realert") after(() => notifyReady(order));
    return { ok: true, order };
  } catch (error) {
    if (error instanceof OrderError) return { ok: false, error: error.message };
    throw error;
  }
}

export type LoginState = { error?: string };

export async function loginAction(
  slug: string,
  _previous: LoginState,
  formData: FormData,
): Promise<LoginState> {
  if (!(await getRestaurant(slug))) return { error: "المطعم غير موجود" };

  const key = `${await clientKey()}:${slug}`;
  const lockedMs = loginLockedFor(key);
  if (lockedMs > 0) {
    return { error: `محاولات كثيرة. حاول بعد ${Math.ceil(lockedMs / 60_000)} دقيقة` };
  }

  const password = formData.get("password");
  if (typeof password !== "string" || !verifyStaffPassword(slug, password)) {
    recordFailedLogin(key);
    return { error: "كلمة السر غير صحيحة" };
  }

  clearFailedLogins(key);
  (await cookies()).set(sessionCookieName(slug), createSessionValue(slug), {
    httpOnly: true,
    sameSite: "lax",
    secure: (await publicBaseUrl()).startsWith("https://"),
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  redirect(`/${slug}/staff`);
}

export async function logoutAction(slug: string) {
  (await cookies()).delete(sessionCookieName(slug));
  redirect(`/${slug}/staff/login`);
}
