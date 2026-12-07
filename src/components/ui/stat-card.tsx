import Link from "next/link";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  hint,
  href,
  tone = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  href?: string;
  tone?: "default" | "warning" | "success" | "danger";
}) {
  const tones = {
    default: "text-slate-900",
    warning: "text-amber-600",
    success: "text-emerald-600",
    danger: "text-red-600",
  } as const;

  const content = (
    <div className="card flex h-full flex-col justify-between gap-1 p-3 lg:p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={cn("text-xl font-semibold tabular-nums lg:text-2xl", tones[tone])}>{value}</p>
      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
    </div>
  );

  return href ? (
    <Link href={href} className="block rounded-xl transition hover:-translate-y-0.5 hover:shadow-md">
      {content}
    </Link>
  ) : (
    content
  );
}
