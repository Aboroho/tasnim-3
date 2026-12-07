import { buildVariantSku } from "@/lib/sku";

export type AttributeSelection = {
  attributeId: string;
  attributeName: string;
  values: { id: string; value: string; sortOrder?: number }[];
};

export type GeneratedVariant = {
  /** Deterministic signature used to detect duplicates across generations. */
  signature: string;
  valueIds: string[];
  sku: string;
  attributesText: string;
  attributes: { attributeId: string; attributeName: string; attributeValueId: string; value: string }[];
};

export function combinationSignature(valueIds: string[]): string {
  return [...valueIds].sort().join("|");
}

/**
 * Cartesian product of the selected attribute values, with deterministic SKUs.
 * Ordering follows attribute sort order and value sort order so the same input
 * always produces the same SKUs.
 */
export function generateVariantCombinations(
  baseSku: string,
  attributes: AttributeSelection[],
): GeneratedVariant[] {
  const usable = attributes
    .filter((attribute) => attribute.values.length > 0)
    .map((attribute) => ({
      ...attribute,
      values: [...attribute.values].sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.value.localeCompare(b.value),
      ),
    }));

  if (usable.length === 0) {
    return [
      {
        signature: "",
        valueIds: [],
        sku: buildVariantSku(baseSku, []),
        attributesText: "",
        attributes: [],
      },
    ];
  }

  let combinations: { picked: { attributeId: string; attributeName: string; id: string; value: string }[] }[] = [
    { picked: [] },
  ];

  for (const attribute of usable) {
    const next: typeof combinations = [];
    for (const combination of combinations) {
      for (const value of attribute.values) {
        next.push({
          picked: [
            ...combination.picked,
            {
              attributeId: attribute.attributeId,
              attributeName: attribute.attributeName,
              id: value.id,
              value: value.value,
            },
          ],
        });
      }
    }
    combinations = next;
  }

  return combinations.map((combination) => {
    const valueIds = combination.picked.map((value) => value.id);
    return {
      signature: combinationSignature(valueIds),
      valueIds,
      sku: buildVariantSku(
        baseSku,
        combination.picked.map((value) => value.value),
      ),
      attributesText: combination.picked.map((value) => value.value).join(" / "),
      attributes: combination.picked.map((value) => ({
        attributeId: value.attributeId,
        attributeName: value.attributeName,
        attributeValueId: value.id,
        value: value.value,
      })),
    };
  });
}
