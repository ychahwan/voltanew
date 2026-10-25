/** Stable React key for page state that is scoped to the active workspace. */
export function tenantScopeKey(tenantId: string | null | undefined): string {
  return tenantId ?? "platform-overview";
}
