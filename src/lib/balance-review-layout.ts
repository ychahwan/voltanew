export type BalanceReviewStatus = "matches" | "needs_review";

export function balanceReviewStatus(difference: number): BalanceReviewStatus {
  return difference === 0 ? "matches" : "needs_review";
}
