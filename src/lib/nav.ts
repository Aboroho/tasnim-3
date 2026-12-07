export type NavItem = {
  label: string;
  href: string;
  icon: string;
  permissions?: string[];
  exact?: boolean;
};

export type NavGroup = { label: string; items: NavItem[] };

/**
 * Navigation is derived from permissions on the server; the client shell only
 * renders what it is given. Courier operations deliberately live inside Orders.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Overview",
    items: [{ label: "Dashboard", href: "/dashboard", icon: "dashboard", exact: true }],
  },
  {
    label: "Orders",
    items: [
      { label: "Order list", href: "/orders", icon: "orders" },
      { label: "Create order", href: "/orders/new", icon: "plus", permissions: ["orders.create"] },
      { label: "Bulk order entry", href: "/orders/bulk", icon: "upload", permissions: ["orders.create"] },
      { label: "Returns", href: "/orders/returns", icon: "returns", permissions: ["returns.view"] },
      { label: "Exchanges", href: "/orders/exchanges", icon: "exchange", permissions: ["exchanges.create"] },
    ],
  },
  {
    label: "Catalog",
    items: [
      { label: "Products", href: "/products", icon: "products", permissions: ["products.view"] },
      { label: "Inventory", href: "/inventory", icon: "inventory", permissions: ["inventory.view"] },
      { label: "Movements", href: "/inventory/movements", icon: "movements", permissions: ["inventory.view"] },
      { label: "Store transfers", href: "/inventory/transfers", icon: "transfers", permissions: ["transfers.view"] },
      { label: "Adjustments", href: "/inventory/adjustments", icon: "adjustments", permissions: ["inventory.view"] },
    ],
  },
  {
    label: "Purchasing",
    items: [
      { label: "Purchase list", href: "/purchases", icon: "purchases", permissions: ["purchases.view"] },
      { label: "Add purchase", href: "/purchases/new", icon: "plus", permissions: ["purchases.create"] },
      { label: "Suppliers", href: "/suppliers", icon: "suppliers", permissions: ["purchases.view"] },
    ],
  },
  {
    label: "People",
    items: [{ label: "Customers", href: "/customers", icon: "customers", permissions: ["customers.view"] }],
  },
  {
    label: "Payments",
    items: [
      { label: "Payment list", href: "/payments", icon: "payments", permissions: ["payments.view"] },
      { label: "Add payment ID", href: "/payments/new", icon: "plus", permissions: ["payments.create"] },
      { label: "Payment history", href: "/payments/history", icon: "history", permissions: ["payments.view"] },
    ],
  },
  {
    label: "Insight",
    items: [{ label: "Reports", href: "/reports", icon: "reports", permissions: ["reports.view"] }],
  },
  {
    label: "Administration",
    items: [
      { label: "Users", href: "/settings/users", icon: "users", permissions: ["users.view"] },
      { label: "Roles", href: "/settings/roles", icon: "roles", permissions: ["roles.manage"] },
      { label: "Employees", href: "/employees", icon: "employees", permissions: ["employees.view"] },
      { label: "Catalog setup", href: "/settings/catalog", icon: "catalog", permissions: ["products.create"] },
      { label: "Settings", href: "/settings", icon: "settings", permissions: ["settings.manage"] },
      { label: "Audit history", href: "/settings/audit", icon: "audit", permissions: ["audit.view"] },
    ],
  },
];

export function visibleNav(permissions: readonly string[]): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.items.filter(
      (item) => !item.permissions || item.permissions.some((permission) => permissions.includes(permission)),
    ),
  })).filter((group) => group.items.length > 0);
}
