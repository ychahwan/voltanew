import { Platform } from "react-native";

/**
 * User-friendly error messages for the mobile app.
 *
 * Convex throws `Error("Uncaught Error: <server message> [Request ID: …]")` —
 * raw messages leak stack details and request IDs to the UI. Every catch in
 * the app routes through `friendlyError()` so users only ever see short,
 * actionable, on-brand text. Actionable validation errors from the server are
 * preserved (sanitized) when they are safe to show.
 */

// ── Localization (lightweight — strings only, no provider needed) ──────────
type Lang = "en" | "ar";

function userLang(): Lang {
  try {
    // Hermes ships with Intl (RN >= 0.70) — resolve the device locale without
    // needing the expo-localization native module.
    const tag = Intl.DateTimeFormat().resolvedOptions().locale ?? "en";
    return /^ar\b/i.test(tag) ? "ar" : "en";
  } catch {
    return "en";
  }
}

const M = {
  network: {
    en: "You appear to be offline. Check your connection and try again.",
    ar: "يبدو أنك غير متصل بالإنترنت. تحقّق من اتصالك وحاول مجددًا.",
  },
  auth: {
    en: "Wrong phone number or password. Please try again.",
    ar: "رقم الهاتف أو كلمة المرور غير صحيحة. حاول مجددًا.",
  },
  authLocked: {
    en: "Too many attempts. Please wait a few minutes and try again.",
    ar: "محاولات كثيرة جدًا. انتظر بضع دقائق ثم حاول مجددًا.",
  },
  sessionExpired: {
    en: "Your session expired. Please sign in again.",
    ar: "انتهت جلستك. يُرجى تسجيل الدخول من جديد.",
  },
  notAllowed: {
    en: "You don't have permission to do that.",
    ar: "ليست لديك صلاحية للقيام بذلك.",
  },
  notFound: {
    en: "That item no longer exists. It may have been removed.",
    ar: "هذا العنصر لم يعد موجودًا. ربما تم حذفه.",
  },
  duplicate: {
    en: "This already exists — try a different name or value.",
    ar: "هذا العنصر موجود مسبقًا — جرّب اسمًا أو قيمة مختلفة.",
  },
  invalid: {
    en: "Some details look incorrect. Please review and try again.",
    ar: "بعض التفاصيل غير صحيحة. راجعها وحاول مجددًا.",
  },
  uploadTooLarge: {
    en: "That file is too large. Please choose a smaller one.",
    ar: "الملف كبير جدًا. يُرجى اختيار ملف أصغر.",
  },
  camera: {
    en: "Camera is unavailable. Check the app's camera permission.",
    ar: "الكاميرا غير متاحة. تحقّق من صلاحية الكاميرا للتطبيق.",
  },
  generic: {
    en: "Something went wrong. Please try again.",
    ar: "حدث خطأ ما. يُرجى المحاولة مجددًا.",
  },
} as const;

// Patterns that SHOULD reach the user, cleaned of stack/request-id noise.
const SAFE_PATTERNS: Array<{ re: RegExp; key: keyof typeof M }> = [
  { re: /must be at least|must be (a )?valid|required/i, key: "invalid" },
  { re: /already exists|duplicate|already (has|been)/i, key: "duplicate" },
  { re: /not found|no such|does not exist/i, key: "notFound" },
  { re: /too large|exceeds|maximum size/i, key: "uploadTooLarge" },
  { re: /camera/i, key: "camera" },
];

function pick(key: keyof typeof M): string {
  const lang = userLang();
  return M[key][lang];
}

/** True if the message looks like infrastructure noise (request IDs, stacks). */
function isNoise(raw: string): boolean {
  return (
    /Request ID/i.test(raw) ||
    /Uncaught Error/i.test(raw) ||
    /at [A-Za-z].*\(/.test(raw) ||
    /CONVEX/i.test(raw) ||
    /node_modules/i.test(raw)
  );
}

/** Strip Convex/stack noise from an otherwise-safe server message. */
function cleanServerMessage(raw: string): string | null {
  let msg = raw;
  msg = msg.replace(/^.*?Uncaught Error:\s*/s, "");
  msg = msg.replace(/\s*\[Request ID:?[^\]]*\]\s*/gi, " ");
  msg = msg.split("\n")[0]?.trim() ?? "";
  msg = msg.replace(/\s+/g, " ");
  // Reject anything that still looks like a stack frame or internal path.
  if (!msg || msg.length > 140 || /at \w|\/|\{|\}|Request ID/i.test(msg)) return null;
  return msg;
}

/**
 * Map any thrown value to a short, user-friendly message.
 * Server validation messages are shown when safe; everything else maps to a
 * friendly category (network, auth, permissions, …).
 */
export function friendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";

  // 1 — Network / connectivity (React Native / fetch layer)
  if (
    /network|fetch|timeout|ECONN|ENOTFOUND|tls|ssl|aborted|offline|unreachable/i.test(raw) ||
    (err instanceof TypeError && /fetch|network/i.test(raw))
  ) {
    return pick("network");
  }

  // 2 — Auth (always generic — never reveal whether the account exists)
  if (/invalid phone|invalid credentials|incorrect|sign.?in failed|failed attempts/i.test(raw)) {
    return /attempt|rate|too many/i.test(raw) ? pick("authLocked") : pick("auth");
  }

  // 3 — Session / permissions
  if (/unauthenticated|not authenticated|UNAUTHORIZED/i.test(raw)) return pick("sessionExpired");
  if (/unauthorized|forbidden|permission|not allowed|admin only|requireRole|requireUser/i.test(raw)) {
    return pick("notAllowed");
  }

  // 4 — Safe server validation messages (sanitized)
  for (const { re, key } of SAFE_PATTERNS) {
    if (re.test(raw)) {
      const cleaned = isNoise(raw) ? cleanServerMessage(raw) : raw.trim();
      return cleaned ?? pick(key);
    }
  }

  // 5 — Anything noisy or unknown → generic
  if (isNoise(raw)) return pick("generic");
  return pick("generic");
}

/** Platform-aware retry hint (unused on web-style flows; kept for inline tips). */
export function retryHint(): string {
  return Platform.OS === "android"
    ? "Pull down to refresh and try again."
    : "Try again in a moment.";
}
