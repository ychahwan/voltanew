const CONTENT_TOP_GUTTER = 16;
const CONTENT_BOTTOM_GUTTER = 120;
const TAB_BAR_OVERLAP_CLEARANCE = 16;

/** Small extra clearance for native scene rounding at the floating-tab boundary. */
export function cabinetTabBarInset() {
  return TAB_BAR_OVERLAP_CLEARANCE;
}

/** Keep scroll content clear of Android status bars and floating tab bars. */
export function cabinetListInsets(topInset: number, bottomInset: number) {
  const safeTop = Number.isFinite(topInset) ? Math.max(0, topInset) : 0;
  const safeBottom = Number.isFinite(bottomInset) ? Math.max(0, bottomInset) : 0;
  return {
    paddingTop: CONTENT_TOP_GUTTER + safeTop,
    paddingBottom: CONTENT_BOTTOM_GUTTER + safeBottom,
  };
}
