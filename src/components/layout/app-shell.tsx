"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  BarChart3,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  History,
  IdCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PlusCircle,
  RefreshCcw,
  Repeat,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Boxes,
  Truck,
  Upload,
  UserRound,
  Users,
  Wallet,
  X,
  KeyRound,
  Store as StoreIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { NavGroup } from "@/lib/nav";
import { logoutAction } from "@/server/actions/auth";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  orders: ShoppingBag,
  plus: PlusCircle,
  upload: Upload,
  returns: RefreshCcw,
  exchange: Repeat,
  products: Package,
  inventory: Boxes,
  movements: ArrowLeftRight,
  transfers: Truck,
  adjustments: SlidersHorizontal,
  purchases: ClipboardList,
  suppliers: Users,
  customers: UserRound,
  payments: Wallet,
  history: History,
  reports: BarChart3,
  users: ShieldCheck,
  roles: KeyRound,
  employees: IdCard,
  catalog: Sparkles,
  settings: Settings,
  audit: ScrollText,
};

export function AppShell({
  navGroups,
  user,
  stores,
  activeStore,
  businessName,
  children,
}: {
  navGroups: NavGroup[];
  user: { name: string; email: string; roles: string[] };
  stores: { id: string; name: string; code: string }[];
  activeStore: { id: string; name: string; code: string } | null;
  businessName: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const stored = window.localStorage.getItem("tasnim:sidebar");
    if (stored === "collapsed") setCollapsed(true);
  }, []);

  useEffect(() => {
    window.localStorage.setItem("tasnim:sidebar", collapsed ? "collapsed" : "expanded");
  }, [collapsed]);

  const isActive = (href: string, exact?: boolean) => {
    if (exact) return pathname === href;
    if (href === "/orders") return pathname === "/orders" || pathname.startsWith("/orders/") && !pathname.startsWith("/orders/new") && !pathname.startsWith("/orders/bulk") && !pathname.startsWith("/orders/returns") && !pathname.startsWith("/orders/exchanges");
    if (href === "/inventory") return pathname === "/inventory";
    if (href === "/payments") return pathname === "/payments" || /^\/payments\/[^/]+$/.test(pathname);
    if (href === "/products") return pathname.startsWith("/products");
    if (href === "/purchases") return pathname === "/purchases" || /^\/purchases\/[^/]+$/.test(pathname);
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const sidebar = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-300">
      <div className={cn("flex h-14 items-center gap-2 border-b border-white/10 px-3", collapsed && "lg:justify-center")}>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-600 text-sm font-bold text-white">
          {businessName.slice(0, 1).toUpperCase()}
        </span>
        <div className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
          <p className="truncate text-sm font-semibold text-white">{businessName}</p>
          <p className="truncate text-[11px] text-slate-400">Business management</p>
        </div>
        <button
          type="button"
          className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-3">
        {navGroups.map((group) => (
          <div key={group.label}>
            <p className={cn("px-2 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500", collapsed && "lg:hidden")}>
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = ICONS[item.icon] ?? Package;
                const active = isActive(item.href, item.exact);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      title={item.label}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                        active
                          ? "bg-brand-600 text-white shadow-sm"
                          : "text-slate-300 hover:bg-white/5 hover:text-white",
                        collapsed && "lg:justify-center lg:px-0",
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className={cn("truncate", collapsed && "lg:hidden")}>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-2">
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          className="hidden w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-slate-400 hover:bg-white/5 hover:text-white lg:flex"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          <span className={cn(collapsed && "lg:hidden")}>Collapse</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-slate-100">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-60 transform transition-transform duration-200 lg:translate-x-0",
          collapsed ? "lg:w-16" : "lg:w-60",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        {sidebar}
      </aside>

      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close navigation overlay"
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <div className={cn("flex min-h-dvh flex-col transition-[padding] duration-200", collapsed ? "lg:pl-16" : "lg:pl-60")}>
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur lg:px-5">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-md p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            <StoreBadge activeStore={activeStore} stores={stores} />
            <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200 sm:inline-flex">
              <Building2 className="h-3 w-3" /> {activeStore ? activeStore.code : "No store"}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="hidden text-right sm:block">
              <p className="text-xs font-medium text-slate-800">{user.name}</p>
              <p className="text-[10px] text-slate-500">{user.roles.join(", ") || "No role"}</p>
            </div>
            <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
              {user.name.slice(0, 2).toUpperCase()}
            </span>
            <form action={logoutAction}>
              <button
                type="submit"
                className="rounded-md p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </form>
          </div>
        </header>

        <main className="min-w-0 flex-1 px-3 py-4 lg:px-6 lg:py-6">{children}</main>
      </div>
    </div>
  );
}

function StoreBadge({
  activeStore,
  stores,
}: {
  activeStore: { id: string; name: string; code: string } | null;
  stores: { id: string; name: string; code: string }[];
}) {
  if (stores.length <= 1) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800">
        <StoreIcon className="h-4 w-4 text-slate-400" />
        {activeStore?.name ?? "No store assigned"}
      </span>
    );
  }

  return (
    <div className="min-w-0">
      <label className="sr-only" htmlFor="header-store">
        Active store
      </label>
      <select
        id="header-store"
        value={activeStore?.id ?? ""}
        onChange={(event) => {
          window.location.href = `/switch-store/${event.currentTarget.value}`;
        }}
        className="max-w-[11rem] rounded-lg border border-slate-300 bg-white py-1 pl-2 pr-7 text-sm font-medium text-slate-800"
      >
        {stores.map((store) => (
          <option key={store.id} value={store.id}>
            {store.name}
          </option>
        ))}
      </select>
    </div>
  );
}
