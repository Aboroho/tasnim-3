import { describe, expect, it } from "vitest";
import { generateVariantCombinations, combinationSignature } from "@/lib/variants";
import { buildVariantSku, isValidSku, normalizeSkuPart } from "@/lib/sku";

const colorSize = [
  {
    attributeId: "attr-color",
    attributeName: "Color",
    values: [
      { id: "v-black", value: "Black", sortOrder: 0 },
      { id: "v-tan", value: "Tan", sortOrder: 1 },
    ],
  },
  {
    attributeId: "attr-size",
    attributeName: "Size",
    values: [
      { id: "s-36", value: "36", sortOrder: 0 },
      { id: "s-37", value: "37", sortOrder: 1 },
    ],
  },
];

describe("variant generation", () => {
  it("builds the documented deterministic SKU shape", () => {
    expect(buildVariantSku("TS08", ["BLACK", "36"])).toBe("TS08-BLACK-36");
    expect(buildVariantSku("ts08", ["Black", "36"])).toBe("TS08-BLACK-36");
    expect(buildVariantSku("TS 08", ["Beige/Tan", "36 "])).toBe("TS08-BEIGETAN-36");
  });

  it("normalizes without depending on display formatting", () => {
    expect(normalizeSkuPart("  nude-beige ")).toBe("NUDEBEIGE");
    expect(isValidSku("TS08-BLACK-36")).toBe(true);
    expect(isValidSku("ts08 black")).toBe(false);
  });

  it("produces the full cartesian product with stable SKUs", () => {
    const combos = generateVariantCombinations("TS08", colorSize);
    expect(combos).toHaveLength(4);
    expect(combos.map((combo) => combo.sku).sort()).toEqual([
      "TS08-BLACK-36",
      "TS08-BLACK-37",
      "TS08-TAN-36",
      "TS08-TAN-37",
    ]);
    expect(new Set(combos.map((combo) => combo.signature)).size).toBe(4);
  });

  it("is stable across re-generation even when value input order changes", () => {
    const first = generateVariantCombinations("TS08", colorSize).map((combo) => combo.sku);
    const shuffledValues = colorSize.map((attribute) => ({
      ...attribute,
      values: [...attribute.values].reverse(),
    }));
    const second = generateVariantCombinations("TS08", shuffledValues).map((combo) => combo.sku);
    expect(second).toEqual(first);
  });

  it("appends SKU parts in configured attribute order", () => {
    const sizeFirst = generateVariantCombinations("TS08", [colorSize[1]!, colorSize[0]!]);
    expect(sizeFirst[0]!.sku).toBe("TS08-36-BLACK");
  });

  it("returns a single SKU when a product has no attributes", () => {
    const combos = generateVariantCombinations("BAG-01", []);
    expect(combos).toHaveLength(1);
    expect(combos[0]!.sku).toBe("BAG01");
    expect(combos[0]!.valueIds).toEqual([]);
  });

  it("detects duplicate combinations by signature", () => {
    expect(combinationSignature(["a", "b"])).toBe(combinationSignature(["b", "a"]));
    expect(combinationSignature(["a", "b"])).not.toBe(combinationSignature(["a", "c"]));
  });
});
