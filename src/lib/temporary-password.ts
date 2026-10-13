/** Generate an operator-shareable temporary password from the platform CSPRNG. */
export function generateTemporaryPassword(
  source: { randomUUID: () => string } = globalThis.crypto,
): string {
  return `temp-${source.randomUUID().replace(/-/g, "")}`;
}
