/** Stable React key for page state scoped to the authenticated user and workspace. */
export function tenantScopeKey(
  userId: string | null | undefined,
  tenantId: string | null | undefined,
): string {
  return `${userId ?? "anonymous"}:${tenantId ?? "platform-overview"}`;
}
