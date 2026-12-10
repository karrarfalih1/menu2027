import { sendNotification, WebPushError } from "web-push";
import { getRestaurant } from "./menu";
import {
  claimDueReminders,
  deleteSubscriptionEverywhere,
  listSubscriptions,
  type Order,
} from "./orders";

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag: string;
};

function vapidDetails() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export function isPushConfigured() {
  return vapidDetails() !== null;
}

/**
 * نقطة التنبيه الوحيدة. أي قناة إضافية (SMS، واتساب) تُضاف هنا
 * دون أن يتغير شيء في من يستدعيها.
 */
export async function notifyReady(order: Order) {
  await sendPush(order);
}

async function sendPush(order: Order) {
  const vapid = vapidDetails();
  if (!vapid) return;
  const subscriptions = listSubscriptions(order.token);
  if (subscriptions.length === 0) return;

  const restaurant = await getRestaurant(order.restaurantSlug);
  const reminder = order.alertCount > 1;
  const payload: PushPayload = {
    title: reminder ? `تذكير: طلبك رقم ${order.number} بانتظارك` : `طلبك رقم ${order.number} جاهز`,
    body: `تفضّل لاستلامه${restaurant ? ` من ${restaurant.name}` : ""}`,
    url: `/p/${order.token}`,
    tag: `order-${order.token}`,
  };

  await Promise.all(
    subscriptions.map(async ({ endpoint, p256dh, auth }) => {
      try {
        await sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify(payload), {
          vapidDetails: vapid,
          TTL: 15 * 60,
          urgency: "high",
          // الموضوع يستبدل أي إشعار لنفس الطلب لم يُسلَّم بعد، فلا يتراكم على الجهاز.
          topic: order.token,
          timeout: 10_000,
        });
      } catch (error) {
        if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
          deleteSubscriptionEverywhere(endpoint);
        } else {
          console.error("[pager] فشل إرسال إشعار", order.token, error);
        }
      }
    }),
  );
}

export async function sendDueReminders(): Promise<number> {
  const due = claimDueReminders();
  await Promise.all(due.map((order) => notifyReady(order)));
  return due.length;
}
