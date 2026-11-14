/** Route to meter capture while keeping the current cabinet selected. */
export function cabinetMeterPhotoRoute(cabinetId: string) {
  return {
    pathname: "./meter-scan" as const,
    params: { cabinetId },
  };
}

/** Route to manual meter entry while keeping the current cabinet selected. */
export function cabinetManualReadingRoute(cabinetId: string) {
  return {
    pathname: "./manual-reading" as const,
    params: { cabinetId },
  };
}
