import { redirect } from "next/navigation";
import { getAuthContext } from "@/server/auth/context";

export default async function RootPage() {
  const context = await getAuthContext();
  if (!context) redirect("/login");
  if (context.user.mustChangePassword) redirect("/change-password");
  if (!context.activeStore) redirect("/select-store");
  redirect("/dashboard");
}
