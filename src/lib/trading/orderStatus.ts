import type { DbOrderStatus } from "./angelRules";

/** How each order status reads on screen, and its colour. */
export const ORDER_STATUS: Record<DbOrderStatus, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" | "brand" }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  PENDING_APPROVAL: { label: "Awaiting approval", tone: "warning" },
  QUEUED: { label: "Queued", tone: "info" },
  SUBMITTING: { label: "Sending", tone: "info" },
  PLACED: { label: "Open at Angel", tone: "brand" },
  PARTIALLY_FILLED: { label: "Part filled", tone: "brand" },
  EXECUTED: { label: "Executed", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};
