"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Search, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

export type FilterOption = { value: string; label: string };

export type FilterField =
  | { type: "search"; name: string; placeholder?: string; className?: string }
  | { type: "select"; name: string; label: string; options: FilterOption[]; className?: string }
  | { type: "date"; name: string; label: string; className?: string };

/**
 * Server-driven list filters: the URL is the source of truth, so list state is
 * preserved when navigating to a detail page and back. Only the search box is
 * debounced; there is no client-side data fetching.
 */
export function ListFilters({
  fields,
  className,
  children,
}: {
  fields: FilterField[];
  className?: string;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const searchField = fields.find((field) => field.type === "search");
  const [searchValue, setSearchValue] = useState(() =>
    searchField ? (searchParams.get(searchField.name) ?? "") : "",
  );
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === "") params.delete(key);
        else params.set(key, value);
      }
      params.delete("page");
      const query = params.toString();
      startTransition(() => {
        router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
      });
    },
    [pathname, router, searchParams],
  );

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const onSearchChange = (name: string, value: string) => {
    setSearchValue(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => pushParams({ [name]: value || null }), 350);
  };

  const rest = fields.filter((field) => field.type !== "search");
  const activeCount = rest.filter((field) => searchParams.get(field.name)).length;

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {searchField ? (
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              name={searchField.name}
              value={searchValue}
              onChange={(event) => onSearchChange(searchField.name, event.target.value)}
              placeholder={searchField.placeholder ?? "Search…"}
              className="input pl-8"
              autoComplete="off"
              enterKeyHint="search"
            />
            {isPending ? (
              <Loader2 className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-400" />
            ) : null}
          </div>
        ) : null}

        {rest.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 sm:hidden",
              activeCount > 0 && "border-brand-300 bg-brand-50 text-brand-700",
            )}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filters{activeCount > 0 ? ` (${activeCount})` : ""}
          </button>
        ) : null}

        <div className="hidden flex-wrap items-center gap-2 sm:flex">
          {rest.map((field) => (
            <FilterControl
              key={field.name}
              field={field}
              value={searchParams.get(field.name) ?? ""}
              onChange={pushParams}
            />
          ))}
          {activeCount > 0 ? (
            <button
              type="button"
              onClick={() => {
                const cleared: Record<string, null> = {};
                for (const field of rest) cleared[field.name] = null;
                pushParams(cleared);
              }}
              className="text-xs text-slate-500 hover:text-slate-700 hover:underline"
            >
              Clear
            </button>
          ) : null}
          {children}
        </div>
      </div>

      {open && rest.length > 0 ? (
        <div className="grid gap-2 sm:hidden">
          {rest.map((field) => (
            <FilterControl
              key={field.name}
              field={field}
              value={searchParams.get(field.name) ?? ""}
              onChange={pushParams}
              stacked
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function FilterControl({
  field,
  value,
  onChange,
  stacked,
}: {
  field: Exclude<FilterField, { type: "search" }>;
  value: string;
  onChange: (updates: Record<string, string | null>) => void;
  stacked?: boolean;
}) {
  if (field.type === "date") {
    return (
      <label className={cn("flex items-center gap-1 text-xs text-slate-500", stacked && "justify-between")}>
        <span className="whitespace-nowrap">{field.label}</span>
        <input
          type="date"
          value={value}
          onChange={(event) => onChange({ [field.name]: event.target.value || null })}
          className="input input-sm w-[9.5rem]"
        />
      </label>
    );
  }

  return (
    <select
      value={value}
      onChange={(event) => onChange({ [field.name]: event.target.value || null })}
      className={cn("input input-sm w-auto min-w-0 max-w-[13rem]", stacked && "w-full max-w-none")}
      aria-label={field.label}
    >
      <option value="">{field.label}: all</option>
      {field.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
