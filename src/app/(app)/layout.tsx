import { redirect } from "next/navigation";
import { requireStoreContext } from "@/server/auth/context";
import { visibleNav } from "@/lib/nav";
import { AppShell } from "@/components/layout/app-shell";
import { getSetting } from "@/server/services/dashboard";
import { SETTING_KEYS } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const context = await requireStoreContext();
  if (context.user.mustChangePassword) redirect("/change-password");

  const businessName = (await getSetting(SETTING_KEYS.businessName)) || "Tasnim";

  return (
    <AppShell
      navGroups={visibleNav(context.permissions)}
      user={{ name: context.user.name, email: context.user.email, roles: context.roles }}
      stores={context.stores}
      activeStore={context.activeStore}
      businessName={businessName}
    >
      {children}
    </AppShell>
  );
}
