/** Show a compact chart only when the backend has real trend data. */
export function kpiTrendLayout(available: boolean) {
  return available
    ? { visible: true, height: 24 }
    : { visible: false, height: 0 };
}
