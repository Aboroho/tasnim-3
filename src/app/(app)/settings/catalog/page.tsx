import { requireStoreContext } from "@/server/auth/context";
import { listAttributes, listChannels, listStores } from "@/server/services/settings";
import { db } from "@/server/db";
import {
  upsertAttributeAction,
  upsertBrandAction,
  upsertCategoryAction,
  upsertChannelAction,
  upsertStoreAction,
} from "@/server/actions/settings";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const metadata = { title: "Catalog setup" };

export default async function CatalogSetupPage() {
  const context = await requireStoreContext("products.create");
  const canManageStores = context.permissions.includes("stores.manage");
  const canManageSettings = context.permissions.includes("settings.manage");

  const [stores, channels, attributes, categories, brands] = await Promise.all([
    listStores(),
    listChannels(),
    listAttributes(),
    db.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Catalog setup</h1>
        <p className="text-sm text-slate-500">
          Stores, sales channels, product attributes (which drive variant generation), categories and brands.
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Stores</CardTitle>
            <span className="text-xs text-slate-500">Each store keeps its own inventory balances</span>
          </CardHeader>
          <CardBody className="space-y-3">
            <ul className="space-y-1 text-xs text-slate-700">
              {stores.map((store) => (
                <li key={store.id} className="flex items-center justify-between gap-2">
                  <span>
                    {store.name} <span className="font-mono text-[10px] text-slate-400">{store.code}</span>
                  </span>
                  <Badge tone={store.isActive ? "success" : "muted"}>{store.isActive ? "Active" : "Inactive"}</Badge>
                </li>
              ))}
            </ul>

            {canManageStores ? (
              <details>
                <summary className="cursor-pointer text-xs font-medium text-slate-600">Edit a store</summary>
                <div className="mt-2 space-y-3">
                  {stores.map((store) => (
                    <ActionForm key={store.id} action={upsertStoreAction} submitLabel="Save" submitSize="sm" className="grid gap-2 sm:grid-cols-2">
                      <input type="hidden" name="id" value={store.id} />
                      <label>
                        <span className="field-label">Name</span>
                        <input name="name" className="input input-sm" defaultValue={store.name} required />
                      </label>
                      <label>
                        <span className="field-label">Code</span>
                        <input name="code" className="input input-sm" defaultValue={store.code} required />
                      </label>
                      <label>
                        <span className="field-label">Phone</span>
                        <input name="phone" className="input input-sm" defaultValue={store.phone ?? ""} />
                      </label>
                      <label>
                        <span className="field-label">Active</span>
                        <select name="isActive" className="input input-sm" defaultValue={store.isActive ? "true" : "false"}>
                          <option value="true">Active</option>
                          <option value="false">Inactive</option>
                        </select>
                      </label>
                      <label className="sm:col-span-2">
                        <span className="field-label">Address</span>
                        <input name="address" className="input input-sm" defaultValue={store.address ?? ""} />
                      </label>
                    </ActionForm>
                  ))}
                </div>
              </details>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sales channels</CardTitle>
            {canManageSettings ? (
              <details className="relative">
                <summary className="cursor-pointer text-xs font-medium text-blue-700">Add channel</summary>
                <div className="absolute right-0 z-10 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                  <ActionForm action={upsertChannelAction} submitLabel="Save" submitSize="sm" resetOnSuccess className="space-y-2">
                    <label>
                      <span className="field-label">Name</span>
                      <input name="name" className="input input-sm" required />
                    </label>
                    <label>
                      <span className="field-label">Code</span>
                      <input name="code" className="input input-sm" placeholder="FACEBOOK" required />
                    </label>
                    <input type="hidden" name="isActive" value="true" />
                  </ActionForm>
                </div>
              </details>
            ) : null}
          </CardHeader>
          <CardBody>
            <ul className="space-y-1 text-xs text-slate-700">
              {channels.map((channel) => (
                <li key={channel.id} className="flex items-center justify-between gap-2">
                  <span>
                    {channel.name} <span className="font-mono text-[10px] text-slate-400">{channel.code}</span>
                  </span>
                  <Badge tone={channel.isActive ? "success" : "muted"}>{channel.isActive ? "Active" : "Inactive"}</Badge>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Attributes</CardTitle>
            <span className="text-xs text-slate-500">Color, size, model → variant combinations</span>
          </CardHeader>
          <CardBody className="space-y-3">
            <ul className="space-y-1 text-xs text-slate-700">
              {attributes.map((attribute) => (
                <li key={attribute.id}>
                  <span className="font-medium">{attribute.name}</span>{" "}
                  <span className="font-mono text-[10px] text-slate-400">{attribute.code}</span>
                  <span className="block text-[11px] text-slate-500">
                    {attribute.values.map((value) => value.value).join(", ")}
                  </span>
                </li>
              ))}
            </ul>

            <details>
              <summary className="cursor-pointer text-xs font-medium text-slate-600">Edit attribute values</summary>
              <div className="mt-2 space-y-3">
                {attributes.map((attribute) => (
                  <ActionForm key={attribute.id} action={upsertAttributeAction} submitLabel="Save" submitSize="sm" className="grid gap-2 sm:grid-cols-[1fr_8rem_2fr]">
                    <input type="hidden" name="id" value={attribute.id} />
                    <label>
                      <span className="field-label">Name</span>
                      <input name="name" className="input input-sm" defaultValue={attribute.name} required />
                    </label>
                    <label>
                      <span className="field-label">Code</span>
                      <input name="code" className="input input-sm" defaultValue={attribute.code} required />
                    </label>
                    <label>
                      <span className="field-label">Values (comma separated)</span>
                      <input name="values" className="input input-sm" defaultValue={attribute.values.map((value) => value.value).join(", ")} required />
                    </label>
                  </ActionForm>
                ))}
              </div>
            </details>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Categories &amp; brands</CardTitle>
          </CardHeader>
          <CardBody className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="field-label">Categories</p>
              <ul className="mb-2 space-y-0.5 text-xs text-slate-700">
                {categories.map((category) => (
                  <li key={category.id}>{category.name}</li>
                ))}
              </ul>
              <ActionForm action={upsertCategoryAction} submitLabel="Add" submitSize="sm" resetOnSuccess className="flex gap-1.5">
                <input name="name" className="input input-sm" placeholder="New category" required />
              </ActionForm>
            </div>
            <div>
              <p className="field-label">Brands</p>
              <ul className="mb-2 space-y-0.5 text-xs text-slate-700">
                {brands.map((brand) => (
                  <li key={brand.id}>{brand.name}</li>
                ))}
              </ul>
              <ActionForm action={upsertBrandAction} submitLabel="Add" submitSize="sm" resetOnSuccess className="flex gap-1.5">
                <input name="name" className="input input-sm" placeholder="New brand" required />
              </ActionForm>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
