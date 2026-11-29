/**
 * Convex surfaces server-side thrown errors to the client as long strings
 * like:
 *   "[CONVEX A(fn)] [Request ID: ...] Server Error Uncaught Error: <message>
 *    at ... Called by client"
 * Extract the human-readable message and map internal codes to friendly text
 * so users never see stack noise in the UI.
 */
export function friendlyAuthError(err: unknown, fallback: string): string {
  return friendlyError(err, fallback);
}

/**
 * General-purpose version for mutation/action errors surfaced in toasts.
 * Server-side validation messages (e.g. "Amount exceeds remaining due (5.00)")
 * are meaningful to users; the Convex wrapper noise around them is not.
 */
export function friendlyError(
  err: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  const data = (err as { data?: unknown } | null)?.data;
  let msg =
    typeof data === "string"
      ? data
      : err instanceof Error
        ? err.message
        : String(err ?? "");

  const idx = msg.indexOf("Uncaught Error:");
  if (idx !== -1) {
    msg = msg.slice(idx + "Uncaught Error:".length);
    const at = msg.indexOf(" at ");
    if (at !== -1) msg = msg.slice(0, at);
  }
  msg = msg.trim();

  if (msg === "InvalidAccountId" || msg === "InvalidSecret") {
    return "Invalid phone number or password";
  }
  if (msg === "TooManyFailedAttempts") {
    return "Too many failed attempts. Please try again in a few minutes.";
  }
  if (
    !msg ||
    msg.includes("CONVEX") ||
    msg.includes("Request ID") ||
    msg.includes("Called by client") ||
    msg.length > 200
  ) {
    return fallback;
  }
  return msg;
}
