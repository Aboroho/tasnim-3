import { cn } from "@/lib/utils";

type Tone =
  | "neutral"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "brand"
  | "muted";

const TONES: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  warning: "bg-amber-50 text-amber-700 ring-amber-200",
  danger: "bg-red-50 text-red-700 ring-red-200",
  info: "bg-sky-50 text-sky-700 ring-sky-200",
  brand: "bg-brand-50 text-brand-700 ring-brand-100",
  muted: "bg-slate-50 text-slate-500 ring-slate-200",
};

export function Badge({
  tone = "neutral",
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
        TONES[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

export const ORDER_STATUS_TONES: Record<string, Tone> = {
  PENDING: "warning",
  CONFIRMED: "info",
  READY_TO_DISPATCH: "brand",
  DISPATCHED: "info",
  PARTIALLY_DELIVERED: "warning",
  DELIVERED: "success",
  RETURN_IN_PROGRESS: "warning",
  PARTIALLY_RETURNED: "warning",
  RETURNED: "danger",
  CANCELLED: "muted",
};

export const COURIER_STATUS_TONES: Record<string, Tone> = {
  in_review: "info",
  pending: "warning",
  hold: "warning",
  delivered: "success",
  partial_delivered: "warning",
  cancelled: "danger",
  delivered_approval_pending: "info",
  partial_delivered_approval_pending: "info",
  cancelled_approval_pending: "info",
};

export const PAYMENT_STATUS_TONES: Record<string, Tone> = {
  DRAFT: "warning",
  REVIEWED: "info",
  CONFIRMED: "success",
  VOID: "muted",
};

export const MATCH_TONES: Record<string, Tone> = {
  MATCHED: "success",
  UNMATCHED: "danger",
  DUPLICATE: "warning",
  CONFLICT: "danger",
};
