import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { requireStoreContext } from "@/server/auth/context";
import { ActionForm } from "@/components/forms/action-form";
import { fetchPaymentAction } from "@/server/actions/payments";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Fetch payment" };

export default async function NewPaymentPage() {
  await requireStoreContext("payments.create");

  return (
    <div className="space-y-3">
      <div>
        <Link href="/payments" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Payments
        </Link>
        <h1 className="text-lg font-semibold text-slate-900">Fetch courier settlement</h1>
        <p className="text-sm text-slate-500">
          One payment batch at a time — nothing is written to orders until you confirm.
        </p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Payment ID</CardTitle>
            <span className="text-xs text-slate-500">Letters, digits and dashes · e.g. SFC-88213</span>
          </CardHeader>
          <CardBody>
            <ActionForm action={fetchPaymentAction} submitLabel="Fetch from Steadfast" className="space-y-3">
              <label>
                <span className="field-label">Steadfast payment ID</span>
                <input name="paymentId" className="input" placeholder="SFC-88213" required autoComplete="off" autoFocus />
              </label>
              <p className="text-xs text-slate-500">
                The raw provider response is snapshotted with a SHA-256 hash before any parsing, so every review can be
                traced back to exactly what Steadfast returned.
              </p>
            </ActionForm>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-slate-400" /> How confirmation works
            </CardTitle>
          </CardHeader>
          <CardBody>
            <ol className="space-y-2 text-xs text-slate-600">
              <li>1. Fetch — persisted snapshot, normalized lines, automatic matching by invoice and consignment.</li>
              <li>2. Review — every unmatched line must be matched to an order or deliberately excluded.</li>
              <li>3. Confirm — a single transaction writes the allocations and updates each order&apos;s newest settlement summary.</li>
              <li>4. Earlier settlement batches stay on the order; nothing is overwritten.</li>
            </ol>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
