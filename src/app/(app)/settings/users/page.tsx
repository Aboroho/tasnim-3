import { requireStoreContext } from "@/server/auth/context";
import { listRoles, listStores, listUsers } from "@/server/services/settings";
import { createUserAction, resetUserPasswordAction, updateUserAccessAction } from "@/server/actions/settings";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatDateTime } from "@/lib/dates";

export const metadata = { title: "Users" };

export default async function UsersPage() {
  const context = await requireStoreContext("users.view");
  const [users, roles, stores] = await Promise.all([listUsers(), listRoles(), listStores()]);
  const canManage = context.permissions.includes("users.manage");

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Users</h1>
        <p className="text-sm text-slate-500">
          Roles and store access are enforced on the server for every action and page. New users must change their
          password at first sign-in.
        </p>
      </div>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Create user</CardTitle>
          </CardHeader>
          <CardBody>
            <ActionForm action={createUserAction} submitLabel="Create user" className="space-y-3" resetOnSuccess>
              <div className="grid gap-2 sm:grid-cols-4">
                <label>
                  <span className="field-label">Name *</span>
                  <input name="name" className="input" required />
                </label>
                <label>
                  <span className="field-label">Email *</span>
                  <input name="email" type="email" className="input" required autoComplete="off" />
                </label>
                <label>
                  <span className="field-label">Phone</span>
                  <input name="phone" className="input" />
                </label>
                <label>
                  <span className="field-label">Temp password *</span>
                  <input name="password" className="input" required autoComplete="new-password" />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <fieldset>
                  <legend className="field-label">Roles</legend>
                  <div className="flex flex-wrap gap-2">
                    {roles.map((role) => (
                      <label key={role.id} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-700">
                        <input type="checkbox" name="roleIds" value={role.id} className="h-3.5 w-3.5 rounded border-slate-300" />
                        {role.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset>
                  <legend className="field-label">Stores</legend>
                  <div className="flex flex-wrap gap-2">
                    {stores.map((store) => (
                      <label key={store.id} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-700">
                        <input type="checkbox" name="storeIds" value={store.id} className="h-3.5 w-3.5 rounded border-slate-300" />
                        {store.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}

      <div className="space-y-2">
        {users.map((user) => (
          <Card key={user.id}>
            <CardHeader>
              <div>
                <CardTitle>{user.name}</CardTitle>
                <p className="text-xs text-slate-500">
                  {user.email}
                  {user.phone ? ` · ${user.phone}` : ""} · last login {formatDateTime(user.lastLoginAt)} · joined{" "}
                  {formatDate(user.createdAt)}
                </p>
              </div>
              <Badge tone={user.status === "ACTIVE" ? "success" : "muted"}>{user.status.toLowerCase()}</Badge>
            </CardHeader>
            <CardBody>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {user.roles.map((entry) => (
                  <Badge key={entry.role.id} tone="brand">
                    {entry.role.name}
                  </Badge>
                ))}
                {user.stores.map((entry) => (
                  <Badge key={entry.store.id} tone="neutral">
                    {entry.store.name}
                  </Badge>
                ))}
              </div>

              {canManage ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs font-medium text-slate-600">Edit access</summary>
                  <div className="mt-2 space-y-3">
                    <ActionForm action={updateUserAccessAction} submitLabel="Save access" submitSize="sm" className="space-y-2">
                      <input type="hidden" name="targetUserId" value={user.id} />
                      <div className="grid gap-2 sm:grid-cols-3">
                        <fieldset className="sm:col-span-1">
                          <legend className="field-label">Status</legend>
                          <select name="status" defaultValue={user.status} className="input input-sm">
                            <option value="ACTIVE">Active</option>
                            <option value="INACTIVE">Inactive</option>
                          </select>
                        </fieldset>
                        <fieldset>
                          <legend className="field-label">Roles</legend>
                          <div className="flex flex-wrap gap-1.5">
                            {roles.map((role) => (
                              <label key={role.id} className="inline-flex items-center gap-1 rounded border border-slate-300 px-1.5 py-0.5 text-[11px]">
                                <input
                                  type="checkbox"
                                  name="roleIds"
                                  value={role.id}
                                  defaultChecked={user.roles.some((entry) => entry.role.id === role.id)}
                                  className="h-3 w-3 rounded border-slate-300"
                                />
                                {role.name}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <fieldset>
                          <legend className="field-label">Stores</legend>
                          <div className="flex flex-wrap gap-1.5">
                            {stores.map((store) => (
                              <label key={store.id} className="inline-flex items-center gap-1 rounded border border-slate-300 px-1.5 py-0.5 text-[11px]">
                                <input
                                  type="checkbox"
                                  name="storeIds"
                                  value={store.id}
                                  defaultChecked={user.stores.some((entry) => entry.store.id === store.id)}
                                  className="h-3 w-3 rounded border-slate-300"
                                />
                                {store.name}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      </div>
                    </ActionForm>

                    <ActionForm action={resetUserPasswordAction} submitLabel="Reset" submitSize="sm" className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="targetUserId" value={user.id} />
                      <label>
                        <span className="field-label">New password</span>
                        <input name="password" className="input input-sm" placeholder="At least 8 characters" />
                      </label>
                      <label className="inline-flex items-center gap-1 pb-2 text-[11px] text-slate-600">
                        <input type="checkbox" name="mode" value="link" className="h-3.5 w-3.5 rounded border-slate-300" />
                        Generate one-time link instead
                      </label>
                    </ActionForm>
                  </div>
                </details>
              ) : null}
            </CardBody>
          </Card>
        ))}
      </div>
    </div>
  );
}
