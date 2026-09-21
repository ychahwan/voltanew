/** Shared client display helpers — full name everywhere (e.g. "Maria Karam"). */

export interface ClientLike {
  name: string;
  family?: string;
}

/** Full name: first + family, trimmed, single-spaced. */
export function clientFullName(c: ClientLike | undefined | null): string {
  if (!c) return "—";
  return `${c.name} ${c.family ?? ""}`.replace(/\s+/g, " ").trim();
}

/** Full name from raw id + list lookup (returns fallback when not found). */
export function clientNameFromList(
  id: string,
  clients: (ClientLike & { _id: string })[] | undefined,
  fallback = "—",
): string {
  const c = clients?.find((x) => x._id === id);
  return c ? clientFullName(c) : fallback;
}
