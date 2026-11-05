/** Release browser-created blob previews without touching remote storage URLs. */
export function revokeObjectUrl(
  url: string,
  revoke: (url: string) => void = URL.revokeObjectURL.bind(URL),
): void {
  if (url.startsWith("blob:")) revoke(url);
}
