import { redirect } from "next/navigation";
import { getAuthContext } from "@/server/auth/context";
import { LoginForm } from "@/features/auth/login-form";

export const metadata = { title: "Sign in — Tasnim" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ changed?: string }>;
}) {
  const context = await getAuthContext();
  if (context) {
    redirect(context.activeStore ? "/dashboard" : "/select-store");
  }
  const params = await searchParams;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-900 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-brand-600 text-lg font-bold text-white">
            T
          </span>
          <h1 className="text-xl font-semibold text-white">Tasnim Business</h1>
          <p className="mt-1 text-sm text-slate-400">Sign in to manage orders, stock and settlements.</p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-xl">
          {params.changed ? (
            <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              Password updated. Sign in with your new password.
            </p>
          ) : null}
          <LoginForm />
        </div>

        <p className="mt-4 text-center text-xs text-slate-500">
          Staff accounts are created by an administrator. Forgotten passwords are reset by an admin.
        </p>
      </div>
    </main>
  );
}
