/** Select client rows reported as visible by the DataTable. `null` means the
 * table has not reported its first filtered set yet; an empty array is a real
 * empty selection. */
export function selectVisibleRows<T extends { _id: string }>(
  rows: readonly T[],
  visibleIds: readonly string[] | null,
): T[] {
  if (visibleIds === null) return [...rows];
  const visible = new Set(visibleIds);
  return rows.filter((row) => visible.has(row._id));
}
