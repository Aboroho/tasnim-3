import { NextResponse } from "next/server";
import { assertPermission } from "@/server/auth/context";
import { toCsv } from "@/server/services/reports";
import { buildReport, customerExportRows, type ReportKey, type ReportDataset } from "@/server/reports/datasets";
import { buildXlsx } from "@/server/reports/xlsx";
import { endOfDhakaDay, startOfDhakaDay } from "@/lib/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REPORT_KEYS: ReportKey[] = [
  "orders",
  "sales-by-date",
  "sales-by-variant",
  "sales-by-channel",
  "sales-by-store",
  "inventory",
  "movements",
  "purchases",
  "settlements",
  "returns",
  "courier",
];

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export async function GET(request: Request) {
  let context;
  try {
    context = await assertPermission("reports.export");
  } catch {
    return NextResponse.json({ error: "Not authorised to export reports." }, { status: 403 });
  }

  const url = new URL(request.url);
  const requested = url.searchParams.get("report") ?? "orders";
  const format = (url.searchParams.get("format") ?? "csv").toLowerCase() === "xlsx" ? "xlsx" : "csv";
  const scope = url.searchParams.get("scope") === "business" ? "business" : "store";
  const search = url.searchParams.get("q")?.trim() || undefined;

  // Store scope is always the session's active store; business scope is an explicit opt-in.
  const storeId = scope === "business" ? null : (context.activeStore?.id ?? null);
  if (scope === "store" && !storeId) {
    return NextResponse.json({ error: "Select a store before exporting." }, { status: 400 });
  }

  const from = startOfDhakaDay(url.searchParams.get("from") ?? undefined) ?? new Date(Date.now() - 29 * 86400000);
  const to = endOfDhakaDay(url.searchParams.get("to") ?? undefined) ?? new Date();

  let dataset: ReportDataset;
  try {
    dataset =
      requested === "customers"
        ? await customerExportRows(search)
        : await buildReport(REPORT_KEYS.includes(requested as ReportKey) ? (requested as ReportKey) : "orders", {
            storeId,
            range: { from, to },
            search,
          });
  } catch (error) {
    console.error("report export failed", error);
    return NextResponse.json({ error: "That report could not be generated." }, { status: 500 });
  }

  const filename = `${requested}-${isoDate(from)}_${isoDate(to)}`;

  if (format === "xlsx") {
    const bytes = buildXlsx({
      sheetName: dataset.title,
      headers: dataset.headers,
      rows: dataset.rows,
    });
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const csv = toCsv(dataset.headers, dataset.rows);
  return new NextResponse(`\uFEFF${csv}`, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
