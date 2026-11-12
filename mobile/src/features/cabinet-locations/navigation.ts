/** Route to meter capture while keeping the current cabinet selected. */
export function cabinetMeterPhotoRoute(cabinetId: string) {
  return {
    pathname: "./meter-scan" as const,
    params: { cabinetId },
  };
}
