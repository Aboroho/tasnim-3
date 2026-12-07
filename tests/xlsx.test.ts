import { describe, expect, it } from "vitest";
import { buildXlsx } from "@/lib/xlsx";

const decoder = new TextDecoder();

describe("XLSX export", () => {
  it("produces a ZIP container with the expected parts", () => {
    const bytes = buildXlsx({
      sheetName: "Orders",
      headers: ["Order", "Total"],
      rows: [
        ["TS-000001", 1250.5],
        ["TS-000002", 0],
      ],
    });
    const text = decoder.decode(bytes);
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'
    for (const part of ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/styles.xml"]) {
      expect(text).toContain(part);
    }
    expect(text).toContain("TS-000001");
    expect(text).toContain("<v>1250.5</v>");
    expect(text).toContain("Orders");
  });

  it("escapes XML and sanitizes sheet names", () => {
    const bytes = buildXlsx({
      sheetName: "Sales/2026: Q4",
      headers: ["Customer & note"],
      rows: [['Ayesha "Arts" <test>']],
    });
    const text = decoder.decode(bytes);
    expect(text).toContain("Sales 2026  Q4");
    expect(text).toContain("Customer &amp; note");
    expect(text).toContain("Ayesha &quot;Arts&quot; &lt;test&gt;");
  });

  it("keeps numeric cells unquoted so Excel can sum them", () => {
    const text = decoder.decode(buildXlsx({ sheetName: "S", headers: ["Qty"], rows: [[12], [0]] }));
    expect(text).toContain('<c r="A2"><v>12</v></c>');
  });
});
