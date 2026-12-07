import { redirect } from "next/navigation";
import { getAuthContext } from "@/server/auth/context";
import { ChangePasswordForm } from "@/features/auth/change-password-form";

export const metadata = { title: "Change password" };

export default async function ChangePasswordPage() {
  const context = await getAuthContext();
  if (!context) redirect("/login");

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-sm">
        <h1 className="text-lg font-semibold text-slate-900">Set a new password</h1>
        <p className="mt-1 mb-4 text-sm text-slate-500">
          {context.user.mustChangePassword
            ? "Your account was created with a temporary password. Choose your own password to continue."
            : "Update the password for your account."}
        </p>
        <div className="card card-pad">
          <ChangePasswordForm forced={context.user.mustChangePassword} />
        </div>
      </div>
    </main>
  );
}
