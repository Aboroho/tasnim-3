import { requireStoreContext } from "@/server/auth/context";
import { listRoles } from "@/server/services/settings";
import { updateRolePermissionsAction } from "@/server/actions/settings";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PERMISSIONS } from "@/lib/permissions";

export const metadata = { title: "Roles" };

export default async function RolesPage() {
  await requireStoreContext("roles.manage");
  const roles = await listRoles();

  const grouped = PERMISSIONS.reduce<Map<string, typeof PERMISSIONS>>((map, permission) => {
    const list = map.get(permission.group) ?? [];
    list.push(permission);
    map.set(permission.group, list);
    return map;
  }, new Map());

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Roles &amp; permissions</h1>
        <p className="text-sm text-slate-500">
          Permissions are checked on the server for every page, action and route handler. Hiding a button never grants or
          denies access on its own.
        </p>
      </div>

      {roles.map((role) => {
        const granted = new Set(role.permissions.map((entry) => entry.permission.key));
        const isAdmin = role.name === "Admin";
        return (
          <Card key={role.id}>
            <CardHeader>
              <div>
                <CardTitle>{role.name}</CardTitle>
                <p className="text-xs text-slate-500">
                  {role.description ?? "—"} · {role._count.users} user(s) · {granted.size} permission(s)
                </p>
              </div>
              <Badge tone={isAdmin ? "brand" : role.isSystem ? "info" : "neutral"}>
                {isAdmin ? "All permissions" : role.isSystem ? "System role" : "Custom"}
              </Badge>
            </CardHeader>
            <CardBody>
              {isAdmin ? (
                <p className="text-xs text-slate-600">The Admin role always holds every permission and cannot be edited.</p>
              ) : (
                <ActionForm action={updateRolePermissionsAction} submitLabel="Save permissions" submitSize="sm" className="space-y-3">
                  <input type="hidden" name="roleId" value={role.id} />
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {Array.from(grouped.entries()).map(([group, permissions]) => (
                      <fieldset key={group} className="rounded-lg border border-slate-200 p-2">
                        <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          {group}
                        </legend>
                        <div className="space-y-1">
                          {permissions.map((permission) => (
                            <label key={permission.key} className="flex items-start gap-1.5 text-xs text-slate-700">
                              <input
                                type="checkbox"
                                name="permissionKeys"
                                value={permission.key}
                                defaultChecked={granted.has(permission.key)}
                                className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300"
                              />
                              <span>
                                {permission.label}
                                <span className="block font-mono text-[10px] text-slate-400">{permission.key}</span>
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    ))}
                  </div>
                </ActionForm>
              )}
            </CardBody>
          </Card>
        );
      })}
    </div>
  );
}
