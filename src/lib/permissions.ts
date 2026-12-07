/**
 * Permission catalogue. Keys are `resource.action` and are seeded into the
 * Permission table; roles are granted these keys through RolePermission.
 * Server-side checks are the only authorization that counts.
 */
export const PERMISSION_GROUPS = [
  "Products",
  "Variants",
  "Inventory",
  "Adjustments",
  "Transfers",
  "Purchases",
  "Orders",
  "Order cancellation",
  "Order status",
  "Courier",
  "Delivery",
  "Returns",
  "Exchanges",
  "Payments",
  "Settlements",
  "Customers",
  "Employees",
  "Users",
  "Roles",
  "Stores",
  "Reports",
  "Settings",
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

export type PermissionDef = { key: string; group: PermissionGroup; label: string };

export const PERMISSIONS: PermissionDef[] = [
  { key: "products.view", group: "Products", label: "View products" },
  { key: "products.create", group: "Products", label: "Create products" },
  { key: "products.update", group: "Products", label: "Edit products" },
  { key: "products.archive", group: "Products", label: "Archive products" },

  { key: "variants.update", group: "Variants", label: "Edit variants, SKUs and prices" },

  { key: "inventory.view", group: "Inventory", label: "View inventory" },
  { key: "adjustments.create", group: "Adjustments", label: "Record stock adjustments" },
  { key: "transfers.view", group: "Transfers", label: "View store transfers" },
  { key: "transfers.create", group: "Transfers", label: "Create and dispatch transfers" },
  { key: "transfers.receive", group: "Transfers", label: "Receive transfers" },

  { key: "purchases.view", group: "Purchases", label: "View purchases" },
  { key: "purchases.create", group: "Purchases", label: "Create purchases and suppliers" },
  { key: "purchases.confirm", group: "Purchases", label: "Confirm purchases" },
  { key: "purchases.receive", group: "Purchases", label: "Receive purchase stock" },

  { key: "orders.view", group: "Orders", label: "View orders" },
  { key: "orders.create", group: "Orders", label: "Create orders" },
  { key: "orders.update", group: "Orders", label: "Edit orders" },
  { key: "orders.cancel", group: "Order cancellation", label: "Cancel orders" },
  { key: "orders.status", group: "Order status", label: "Change internal order status" },
  { key: "courier.book", group: "Courier", label: "Send orders to courier" },
  { key: "courier.dispatch", group: "Courier", label: "Confirm physical dispatch" },
  { key: "delivery.record", group: "Delivery", label: "Record delivery outcomes" },

  { key: "returns.view", group: "Returns", label: "View returns" },
  { key: "returns.create", group: "Returns", label: "Create returns" },
  { key: "returns.receive", group: "Returns", label: "Record physical return receipt" },
  { key: "returns.inspect", group: "Returns", label: "Inspect returned goods" },
  { key: "exchanges.create", group: "Exchanges", label: "Create exchanges" },

  { key: "payments.view", group: "Payments", label: "View payments and settlements" },
  { key: "payments.create", group: "Payments", label: "Fetch courier payment IDs" },
  { key: "payments.confirm", group: "Settlements", label: "Confirm settlements" },

  { key: "customers.view", group: "Customers", label: "View customers" },
  { key: "customers.create", group: "Customers", label: "Create customers" },
  { key: "customers.update", group: "Customers", label: "Edit customers" },

  { key: "employees.view", group: "Employees", label: "View employees" },
  { key: "employees.manage", group: "Employees", label: "Manage employees" },
  { key: "users.view", group: "Users", label: "View users" },
  { key: "users.manage", group: "Users", label: "Manage users" },
  { key: "roles.manage", group: "Roles", label: "Manage roles and permissions" },
  { key: "stores.switch", group: "Stores", label: "Switch active store" },
  { key: "stores.manage", group: "Stores", label: "Manage stores" },
  { key: "reports.view", group: "Reports", label: "View reports" },
  { key: "reports.export", group: "Reports", label: "Export reports" },
  { key: "settings.manage", group: "Settings", label: "Manage business settings" },
  { key: "audit.view", group: "Settings", label: "View audit history" },
] as const;

export const PERMISSION_KEYS = PERMISSIONS.map((permission) => permission.key);
export type PermissionKey = string;

export const ROLE_PRESETS: { name: string; description: string; permissions: string[] | "*" }[] = [
  { name: "Admin", description: "Full access to every business function", permissions: "*" },
  {
    name: "Manager",
    description: "Runs day-to-day operations across stores",
    permissions: PERMISSIONS.map((p) => p.key).filter((key) => key !== "roles.manage" && key !== "stores.manage"),
  },
  {
    name: "Sales",
    description: "Creates orders and manages customers",
    permissions: [
      "products.view",
      "inventory.view",
      "orders.view",
      "orders.create",
      "orders.update",
      "orders.status",
      "orders.cancel",
      "courier.book",
      "delivery.record",
      "returns.view",
      "returns.create",
      "customers.view",
      "customers.create",
      "customers.update",
      "reports.view",
    ],
  },
  {
    name: "Inventory",
    description: "Manages catalog, stock, purchases and transfers",
    permissions: [
      "products.view",
      "products.create",
      "products.update",
      "products.archive",
      "variants.update",
      "inventory.view",
      "adjustments.create",
      "transfers.view",
      "transfers.create",
      "transfers.receive",
      "purchases.view",
      "purchases.create",
      "purchases.confirm",
      "purchases.receive",
      "orders.view",
      "returns.view",
      "returns.receive",
      "returns.inspect",
      "reports.view",
    ],
  },
  {
    name: "Courier",
    description: "Books parcels, confirms dispatch and tracks deliveries",
    permissions: [
      "orders.view",
      "orders.status",
      "courier.book",
      "courier.dispatch",
      "delivery.record",
      "returns.view",
      "returns.create",
      "inventory.view",
      "payments.view",
      "reports.view",
    ],
  },
  {
    name: "Viewer",
    description: "Read-only access",
    permissions: ["products.view", "inventory.view", "orders.view", "customers.view", "reports.view", "purchases.view", "returns.view", "payments.view"],
  },
];

export function hasPermission(permissions: readonly string[], key: string): boolean {
  return permissions.includes(key);
}

export function hasAnyPermission(permissions: readonly string[], keys: readonly string[]): boolean {
  return keys.some((key) => permissions.includes(key));
}
