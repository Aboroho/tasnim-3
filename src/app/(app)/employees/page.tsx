import { requireStoreContext } from "@/server/auth/context";
import { listEmployees, listStores, listUsers } from "@/server/services/settings";
import { upsertEmployeeAction } from "@/server/actions/settings";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/dates";

export const metadata = { title: "Employees" };

export default async function EmployeesPage() {
  const context = await requireStoreContext("employees.view");
  const canManage = context.permissions.includes("employees.manage");
  const [employees, stores, users] = await Promise.all([listEmployees(), listStores(), listUsers()]);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Employees</h1>
        <p className="text-sm text-slate-500">
          Staff records with optional store and login link. No payroll, no salary data — this is an operating roster.
        </p>
      </div>

      {canManage ? (
        <Card>
          <CardHeader>
            <CardTitle>Add employee</CardTitle>
          </CardHeader>
          <CardBody>
            <ActionForm action={upsertEmployeeAction} submitLabel="Save employee" resetOnSuccess className="grid gap-2 sm:grid-cols-3">
              <label>
                <span className="field-label">Code *</span>
                <input name="code" className="input" placeholder="EMP-01" required />
              </label>
              <label>
                <span className="field-label">Full name *</span>
                <input name="fullName" className="input" required />
              </label>
              <label>
                <span className="field-label">Phone</span>
                <input name="phone" className="input" />
              </label>
              <label>
                <span className="field-label">Designation</span>
                <input name="designation" className="input" placeholder="Sales associate" />
              </label>
              <label>
                <span className="field-label">Store</span>
                <select name="storeId" className="input" defaultValue="">
                  <option value="">No store</option>
                  {stores.map((store) => (
                    <option key={store.id} value={store.id}>
                      {store.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="field-label">Linked login</span>
                <select name="userId" className="input" defaultValue="">
                  <option value="">None</option>
                  {users
                    .filter((user) => !employees.some((employee) => employee.user?.id === user.id))
                    .map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.name} · {user.email}
                      </option>
                    ))}
                </select>
              </label>
              <input type="hidden" name="isActive" value="true" />
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Roster</CardTitle>
          <span className="text-xs text-slate-500">{employees.length} employee(s)</span>
        </CardHeader>
        {employees.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-slate-500">No employees recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  <th className="hidden sm:table-cell">Designation</th>
                  <th className="hidden md:table-cell">Store</th>
                  <th className="hidden lg:table-cell">Login</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {employees.map((employee) => (
                  <tr key={employee.id}>
                    <td className="font-mono text-xs">{employee.code}</td>
                    <td>
                      <p className="text-sm text-slate-800">{employee.fullName}</p>
                      <p className="text-[11px] text-slate-500">
                        {employee.phone ?? "—"} · joined {formatDate(employee.joinedAt)}
                      </p>
                    </td>
                    <td className="hidden text-xs text-slate-600 sm:table-cell">{employee.designation ?? "—"}</td>
                    <td className="hidden text-xs text-slate-600 md:table-cell">{employee.store?.name ?? "—"}</td>
                    <td className="hidden text-xs text-slate-600 lg:table-cell">{employee.user?.email ?? "—"}</td>
                    <td>
                      <Badge tone={employee.isActive ? "success" : "muted"}>
                        {employee.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
