/** Resolve historical billing terms without changing the original assignment. */
export function internetPlanForMonth<T extends string>(
  cable: {
    planId: T;
    planAssignments?: Array<{ effectiveMonth: string; planId: T }>;
  },
  month: string,
): T {
  let selected = cable.planId;
  let effective = "";
  for (const assignment of cable.planAssignments ?? []) {
    if (
      assignment.effectiveMonth <= month &&
      assignment.effectiveMonth > effective
    ) {
      selected = assignment.planId;
      effective = assignment.effectiveMonth;
    }
  }
  return selected;
}
