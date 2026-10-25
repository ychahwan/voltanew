/** Normalize a remote directory search, suppressing incomplete terms. */
export function normalizeServerSearchTerm(
  value: string,
  minimumLength = 2,
): string {
  const term = value.trim();
  const minLength =
    Number.isSafeInteger(minimumLength) && minimumLength > 0
      ? minimumLength
      : 2;
  return Array.from(term).length >= minLength ? term : "";
}
