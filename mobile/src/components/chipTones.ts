export type ChipTone = "neutral" | "success" | "danger" | "warning" | "info" | "primary";

export function statusTone(status: string): ChipTone {
  switch (status) {
    case "done":
    case "approved":
    case "paid":
    case "operational":
      return "success";
    case "rejected":
    case "failed":
    case "offline":
      return "danger";
    case "in_progress":
    case "processing":
    case "maintenance":
    case "partial":
      return "warning";
    case "pending":
    case "open":
      return "info";
    default:
      return "neutral";
  }
}

export function priorityTone(p: string): ChipTone {
  switch (p) {
    case "urgent":
      return "danger";
    case "high":
      return "warning";
    case "medium":
      return "info";
    default:
      return "neutral";
  }
}
