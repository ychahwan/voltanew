/**
 * Message-template engine for WhatsApp bill reminders.
 *
 * Templates are plain text with {{placeholder}} tokens. Rendering is
 * intentionally dependency-free so it can run in any Convex runtime and be
 * unit-tested in isolation.
 *
 * Supported placeholders:
 *   {{name}}      client first name (or full name when no family split)
 *   {{family}}    client family name ("" when absent)
 *   {{fullname}}  "name family" trimmed
 *   {{code}}      client account code, e.g. CL-000123
 *   {{balance}}   outstanding balance, formatted like "12.50" (major units)
 *   {{currency}}  tenant currency code (USD / LBP)
 *   {{month}}     current month name, e.g. September
 *   {{year}}      current year, e.g. 2026
 */

export const MESSAGE_PLACEHOLDERS = [
  "name",
  "family",
  "fullname",
  "code",
  "balance",
  "currency",
  "month",
  "year",
] as const;

const TOKEN_RE = /\{\{\s*([a-zA-Z_]+)\s*\}\}/g;

export type RenderContext = {
  name: string;
  family?: string;
  code: string;
  /** Outstanding balance in cents. */
  balance: number | string;
  currency: string;
};

/** Format cents as a plain major-unit amount, e.g. 1250 -> "12.5". */
export function fmtBalance(cents: number): string {
  return (cents / 100).toFixed(2).replace(/\.00$/, "");
}

/** Use only the server-derived balance in reminder previews. `undefined` means
 * the reactive query is still loading; unavailable/null must not fall back to
 * the client's denormalized balance cache. */
export function reminderPreviewBalance(
  result:
    | { status: "available"; amount: number }
    | { status: "unavailable" }
    | null
    | undefined,
): number | string {
  if (result === undefined) return "…";
  if (result?.status === "available") return result.amount;
  return "Balance unavailable";
}

export function renderTemplate(body: string, ctx: RenderContext): string {
  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const now = new Date();
  const values: Record<string, string> = {
    name: ctx.name.trim(),
    family: (ctx.family ?? "").trim(),
    fullname: `${ctx.name} ${ctx.family ?? ""}`.trim(),
    code: ctx.code,
    balance: typeof ctx.balance === "number" ? fmtBalance(ctx.balance) : ctx.balance,
    currency: ctx.currency,
    month: monthNames[now.getMonth()],
    year: String(now.getFullYear()),
  };
  return body.replace(TOKEN_RE, (_m, token: string) => {
    const v = values[token.toLowerCase()];
    return v !== undefined ? v : "";
  });
}

/** Placeholders referenced by a template body (useful for preview hints). */
export function placeholdersIn(body: string): string[] {
  const found = new Set<string>();
  for (const m of body.matchAll(TOKEN_RE)) {
    found.add(m[1].toLowerCase());
  }
  return [...found];
}

/** Validate a template body; throws with a friendly message when invalid. */
export function assertValidTemplateBody(body: string): void {
  const trimmed = body.trim();
  if (trimmed.length === 0) throw new Error("Message body is required");
  if (trimmed.length > 1024) {
    throw new Error("Message body is too long (max 1024 characters)");
  }
  for (const token of placeholdersIn(body)) {
    if (!(MESSAGE_PLACEHOLDERS as readonly string[]).includes(token)) {
      throw new Error(
        `Unknown placeholder {{${token}}} — allowed: ${MESSAGE_PLACEHOLDERS.map(
          (p) => `{{${p}}}`,
        ).join(", ")}`,
      );
    }
  }
}

/** Hard cap on WhatsApp sends per reminder run (provider/abuse safety). */
export const REMINDER_BULK_CAP = 200;

/**
 * Decide which recipients get dispatched this run, under the bulk cap.
 * Pure so the accounting (skipped-no-phone vs over-cap) is unit-testable.
 */
export function planBulkSend(
  recipients: { canMessage: boolean }[],
  cap: number = REMINDER_BULK_CAP,
): { queueIndices: number[]; skippedNoPhone: number; skippedOverCap: number } {
  const queueIndices: number[] = [];
  let skippedNoPhone = 0;
  let skippedOverCap = 0;
  for (let i = 0; i < recipients.length; i++) {
    if (!recipients[i].canMessage) {
      skippedNoPhone++;
      continue;
    }
    if (queueIndices.length >= cap) {
      skippedOverCap++;
      continue;
    }
    queueIndices.push(i);
  }
  return { queueIndices, skippedNoPhone, skippedOverCap };
}
