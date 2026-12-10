import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 10 * 60 * 1000;

export const sessionCookieName = (slug: string) => `pager_staff_${slug}`;
export const SESSION_MAX_AGE = SESSION_MAX_AGE_S;

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET غير مضبوط أو أقصر من 32 حرفاً (راجع .env.example)");
  }
  return secret;
}

/** STAFF_PASSWORDS="demo:كلمة-السر,other:كلمة-أخرى" */
function staffPassword(slug: string): string | null {
  for (const entry of (process.env.STAFF_PASSWORDS ?? "").split(",")) {
    const separator = entry.indexOf(":");
    if (separator > 0 && entry.slice(0, separator).trim() === slug) {
      return entry.slice(separator + 1).trim() || null;
    }
  }
  return null;
}

export function isStaffLoginConfigured(slug: string) {
  return staffPassword(slug) !== null;
}

function safeEqual(a: string, b: string) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export function verifyStaffPassword(slug: string, password: string) {
  const expected = staffPassword(slug);
  return expected !== null && safeEqual(password, expected);
}

function sign(payload: string) {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

export function createSessionValue(slug: string, now = Date.now()) {
  const payload = `${slug}.${now + SESSION_MAX_AGE_S * 1000}`;
  return `${payload}.${sign(payload)}`;
}

export function verifySessionValue(slug: string, value: string | undefined, now = Date.now()) {
  if (!value) return false;
  const signatureStart = value.lastIndexOf(".");
  if (signatureStart < 0) return false;
  const payload = value.slice(0, signatureStart);
  if (!safeEqual(value.slice(signatureStart + 1), sign(payload))) return false;
  const expiryStart = payload.lastIndexOf(".");
  const expiresAt = Number(payload.slice(expiryStart + 1));
  return payload.slice(0, expiryStart) === slug && Number.isFinite(expiresAt) && expiresAt > now;
}

// في الذاكرة لأن النظام عملية واحدة؛ يكفي لإيقاف التخمين المتكرر على كلمة السر.
const attempts = ((globalThis as { pagerLoginAttempts?: Map<string, { count: number; resetAt: number }> })
  .pagerLoginAttempts ??= new Map());

export function loginLockedFor(key: string, now = Date.now()): number {
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) return 0;
  return entry.count >= MAX_FAILED_LOGINS ? entry.resetAt - now : 0;
}

export function recordFailedLogin(key: string, now = Date.now()) {
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) attempts.set(key, { count: 1, resetAt: now + LOCKOUT_MS });
  else entry.count++;
}

export function clearFailedLogins(key: string) {
  attempts.delete(key);
}
