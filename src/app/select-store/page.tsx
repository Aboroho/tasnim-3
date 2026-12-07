import { redirect } from "next/navigation";
import { Building2 } from "lucide-react";
import { getAuthContext } from "@/server/auth/context";
import { selectStoreAction } from "@/server/actions/auth";

export const metadata = { title: "Choose a store" };

export default async function SelectStorePage() {
  const context = await getAuthContext();
  if (!context) redirect("/login");
  if (context.stores.length === 1) redirect("/dashboard");

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md">
        <h1 className="text-lg font-semibold text-slate-900">Choose a store</h1>
        <p className="mt-1 mb-4 text-sm text-slate-500">
          Signed in as {context.user.name}. Your orders, stock and dispatch actions will use this store.
        </p>

        <div className="grid gap-3">
          {context.stores.map((store) => (
            <form key={store.id} action={selectStoreAction}>
              <input type="hidden" name="storeId" value={store.id} />
              <button
                type="submit"
                className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-brand-300 hover:shadow-md"
              >
                <span className="grid h-10 w-10 place-items-center rounded-lg bg-brand-50 text-brand-700">
                  <Building2 className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-slate-900">{store.name}</span>
                  <span className="block text-xs text-slate-500">Store code {store.code}</span>
                </span>
              </button>
            </form>
          ))}
        </div>
      </div>
    </main>
  );
}
