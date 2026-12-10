import { beforeAll, describe, expect, it } from "vitest";
import {
  clearFailedLogins,
  createSessionValue,
  loginLockedFor,
  recordFailedLogin,
  verifySessionValue,
  verifyStaffPassword,
} from "../auth";

beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
  process.env.STAFF_PASSWORDS = "demo:pa:ss, other:xyz";
});

describe("staff password", () => {
  it("يطابق كلمة سر كل مطعم فقط", () => {
    expect(verifyStaffPassword("demo", "pa:ss")).toBe(true);
    expect(verifyStaffPassword("demo", "xyz")).toBe(false);
    expect(verifyStaffPassword("other", "xyz")).toBe(true);
    expect(verifyStaffPassword("missing", "")).toBe(false);
  });
});

describe("session", () => {
  it("يقبل الجلسة الموقّعة ويرفض التلاعب والانتهاء ومطعماً آخر", () => {
    const now = 1_000_000;
    const value = createSessionValue("demo", now);
    expect(verifySessionValue("demo", value, now)).toBe(true);
    expect(verifySessionValue("other", value, now)).toBe(false);
    expect(verifySessionValue("demo", value, now + 31 * 24 * 3600_000)).toBe(false);
    expect(verifySessionValue("demo", value.replace("demo", "other"), now)).toBe(false);
    expect(verifySessionValue("demo", `${value.slice(0, -2)}xx`, now)).toBe(false);
    expect(verifySessionValue("demo", undefined, now)).toBe(false);
  });
});

describe("login throttling", () => {
  it("يقفل بعد خمس محاولات فاشلة ثم يفتح بعد انتهاء المدة", () => {
    const key = "1.2.3.4:demo";
    for (let i = 0; i < 4; i++) recordFailedLogin(key, 0);
    expect(loginLockedFor(key, 0)).toBe(0);
    recordFailedLogin(key, 0);
    expect(loginLockedFor(key, 0)).toBeGreaterThan(0);
    expect(loginLockedFor(key, 11 * 60_000)).toBe(0);
    clearFailedLogins(key);
  });
});
