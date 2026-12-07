import Link from "next/link";
import { CheckCircle2, XCircle } from "lucide-react";
import { requireStoreContext } from "@/server/auth/context";
import { allSettings } from "@/server/services/dashboard";
import { listStores } from "@/server/services/settings";
import { updateSettingsAction } from "@/server/actions/settings";
import { ActionForm } from "@/components/forms/action-form";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const metadata = { title: "Settings" };

const LABELS: Record<string, { label: string; hint: string }> = {
  "business.name": { label: "Business name", hint: "Shown in the header and on exports." },
  "orders.default_status": { label: "Default order status", hint: "PENDING or CONFIRMED for new orders." },
  "inventory.low_stock_threshold": { label: "Low stock threshold", hint: "Dashboard and inventory alerts." },
  "courier.tracking_sync_interval_minutes": {
    label: "Tracking sync interval (minutes)",
    hint: "Cron cadence for Steadfast status polling.",
  },
  "courier.tracking_sync_batch_size": { label: "Tracking sync batch size", hint: "Bookings polled per cron run." },
};

export default async function SettingsPage() {
  await requireStoreContext("settings.manage");
  const [settings, stores] = await Promise.all([allSettings(), listStores()]);

  const integration = [
    {
      name: "Steadfast API key",
      ready: Boolean(process.env.STEADFAST_API_KEY),
      hint: "STEADFAST_API_KEY",
    },
    {
      name: "Steadfast secret key",
      ready: Boolean(process.env.STEADFAST_SECRET_KEY),
      hint: "STEADFAST_SECRET_KEY",
    },
    {
      name: "Webhook auth token",
      ready: Boolean(process.env.STEADFAST_WEBHOOK_TOKEN),
      hint: "STEADFAST_WEBHOOK_TOKEN",
    },
    {
      name: "Cron secret",
      ready: Boolean(process.env.CRON_SECRET),
      hint: "CRON_SECRET",
    },
  ];

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Settings</h1>
        <p className="text-sm text-slate-500">Business-wide configuration. Store specific data lives in catalog setup.</p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Operational settings</CardTitle>
          </CardHeader>
          <CardBody>
            <ActionForm action={updateSettingsAction} submitLabel="Save settings" className="grid gap-3 sm:grid-cols-2">
              {settings.map((setting) => {
                const meta = LABELS[setting.key] ?? { label: setting.key, hint: "" };
                return (
                  <label key={setting.key}>
                    <span className="field-label">{meta.label}</span>
                    <input name={`setting:${setting.key}`} defaultValue={setting.value} className="input" />
                    <span className="mt-1 block text-[11px] text-slate-500">{meta.hint}</span>
                  </label>
                );
              })}
            </ActionForm>
          </CardBody>
        </Card>

        <div className="space-y-3">
          <Card>
            <CardHeader>
              <CardTitle>Integration readiness</CardTitle>
            </CardHeader>
            <CardBody className="space-y-2">
              {integration.map((entry) => (
                <div key={entry.name} className="flex items-start gap-1.5 text-xs">
                  {entry.ready ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <XCircle className="mt-0.5 h-3.5 w-3.5 text-red-500" />
                  )}
                  <div>
                    <p className="font-medium text-slate-700">{entry.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {entry.ready ? "Configured" : "Missing"} · env <span className="font-mono">{entry.hint}</span>
                    </p>
                  </div>
                </div>
              ))}
              <p className="pt-1 text-[11px] text-slate-500">
                Secrets are read from the server environment only and are never rendered. Values are shown as configured
                or missing — never echoed.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Stores</CardTitle>
              <Link href="/settings/catalog" className="link text-xs">
                Manage
              </Link>
            </CardHeader>
            <CardBody className="space-y-1 text-xs text-slate-600">
              {stores.map((store) => (
                <p key={store.id} className="flex items-center justify-between gap-2">
                  <span>
                    {store.name} <span className="font-mono text-[10px] text-slate-400">{store.code}</span>
                  </span>
                  <Badge tone={store.isActive ? "success" : "muted"}>{store.isActive ? "Active" : "Inactive"}</Badge>
                </p>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
