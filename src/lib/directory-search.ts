/** Search strings that identify one tenant directory record without fuzzy matching. */
export function isExactClientIdentifierSearch(value: string): boolean {
  const search = value.trim();
  return /^CL-[A-Z0-9-]+$/i.test(search) ||
    (/^[+\d ().-]+$/.test(search) && search.replace(/\D/g, "").length >= 7);
}
