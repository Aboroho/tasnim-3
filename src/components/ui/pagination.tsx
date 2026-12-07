import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buildQuery, type SearchParamsRecord } from "@/lib/pagination";
import { cn } from "@/lib/utils";

export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  searchParams,
  basePath,
  label = "records",
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  searchParams: SearchParamsRecord;
  basePath: string;
  label?: string;
}) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const prevDisabled = page <= 1;
  const nextDisabled = page >= pageCount;

  const linkClass =
    "inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-50";
  const disabledClass = "pointer-events-none opacity-40";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-3 py-2.5 text-xs text-slate-500">
      <p>
        {from}–{to} of {total} {label}
        {pageCount > 1 ? ` · page ${page} of ${pageCount}` : ""}
      </p>
      <div className="flex items-center gap-2">
        {[20, 50, 100].map((size) => (
          <Link
            key={size}
            href={`${basePath}${buildQuery(searchParams, { size, page: 1 })}`}
            className={cn(
              "rounded-md px-1.5 py-0.5 hover:bg-slate-100",
              size === pageSize ? "bg-slate-900 text-white hover:bg-slate-800" : "",
            )}
          >
            {size}
          </Link>
        ))}
        <Link
          href={`${basePath}${buildQuery(searchParams, { page: Math.max(1, page - 1) })}`}
          className={cn(linkClass, prevDisabled && disabledClass)}
          aria-disabled={prevDisabled}
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </Link>
        <Link
          href={`${basePath}${buildQuery(searchParams, { page: Math.min(pageCount, page + 1) })}`}
          className={cn(linkClass, nextDisabled && disabledClass)}
          aria-disabled={nextDisabled}
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
