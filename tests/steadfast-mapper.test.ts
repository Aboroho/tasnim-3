import { describe, expect, it } from "vitest";
import { extractSettlementLines, parseDate, paymentSummary } from "@/server/integrations/steadfast/mapper";

describe("Steadfast settlement normalization", () => {
  it("reads nested consignments and keeps every monetary field as a 2dp string", () => {
    const response = {
      payment: {
        payment_id: "SFC-88213",
        method: "bank",
        amount: 12500.5,
        charges: 750.25,
        total: 11750.25,
        status_label: "Paid",
        paid_at: "2026-11-20 10:15:00",
        consignments: [
          {
            invoice: "TS-000101",
            consignment_id: 445566,
            tracking_code: "SF123456",
            cod_amount: 2500.5,
            delivery_charge: 100,
            return_charge: 0,
            other_deduction: 20.5,
            net_payable: 2380,
          },
          {
            invoice: "TS-000102",
            cod_amount: "1000",
            delivery_charge: "80",
          },
        ],
      },
    } as never;

    const lines = extractSettlementLines(response);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      invoice: "TS-000101",
      consignmentId: "445566",
      trackingCode: "SF123456",
      collectedAmount: "2500.50",
      courierCharge: "100.00",
      netPayable: "2380.00",
    });
    // Net payable is derived only when the provider omits it.
    expect(lines[1]!.netPayable).toBe("920.00");
    expect(lines[1]!.consignmentId).toBeNull();
  });

  it("drops rows without an invoice instead of inventing one", () => {
    const lines = extractSettlementLines({ payment: { items: [{ cod_amount: 500 }, { invoice: "TS-1" }] } } as never);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.invoice).toBe("TS-1");
  });

  it("returns nothing for empty payloads", () => {
    expect(extractSettlementLines(null)).toEqual([]);
    expect(extractSettlementLines({} as never)).toEqual([]);
  });

  it("parses provider timestamps and ignores junk", () => {
    expect(parseDate("2026-11-20 10:15:00")?.toISOString()).toBe("2026-11-20T10:15:00.000Z");
    expect(parseDate("not a date")).toBeNull();
    expect(parseDate(12345)).toBeNull();
  });

  it("summarizes the payment header without float artefacts", () => {
    const summary = paymentSummary({
      payment_id: "SFC-1",
      amount: 0.1 + 0.2,
      charges: "5.55",
      total: null,
      created_at: "2026-11-01 09:00:00",
    } as never);
    expect(summary.amount).toBe("0.30");
    expect(summary.courierCharges).toBe("5.55");
    expect(summary.total).toBe("0.30");
    expect(summary.createdAt?.toISOString()).toBe("2026-11-01T09:00:00.000Z");
  });
});
