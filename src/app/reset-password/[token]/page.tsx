import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { hashSessionToken } from "@/server/auth/session";
import { ResetPasswordForm } from "@/features/auth/reset-password-form";

export const metadata = { title: "Reset password" };

export default async function ResetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const record = await db.passwordResetToken.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    select: { expiresAt: true, usedAt: true, user: { select: { name: true, email: true } } },
  });

  if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    redirect("/login");
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-sm">
        <h1 className="text-lg font-semibold text-slate-900">Reset password</h1>
        <p className="mt-1 mb-4 text-sm text-slate-500">
          Setting a new password for {record.user.email}. All existing sessions will be signed out.
        </p>
        <div className="card card-pad">
          <ResetPasswordForm token={token} />
        </div>
      </div>
    </main>
  );
}
