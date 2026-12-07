/**
 * Deterministic SKU helpers.
 *
 * Rule: a variant SKU is `<normalized base SKU>-<normalized attribute values…>`.
 * Normalization never depends on the display name, and generated SKUs are only
 * produced at creation time — editing an attribute's display label afterwards
 * must not rewrite existing SKUs.
 */

export function normalizeSkuPart(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .trim();
}

export function normalizeBaseSku(baseSku: string): string {
  return normalizeSkuPart(baseSku);
}

export function buildVariantSku(baseSku: string, attributeValues: string[]): string {
  const base = normalizeBaseSku(baseSku);
  const parts = attributeValues
    .map((value) => normalizeSkuPart(value))
    .filter((part) => part.length > 0);
  return [base, ...parts].join("-");
}

/** Detects a value that already looks like a manually entered SKU. */
export function isValidSku(value: string): boolean {
  return /^[A-Z0-9][A-Z0-9-]{1,63}$/.test(value.trim().toUpperCase());
}

export function attributesText(items: { attributeName: string; value: string }[]): string {
  return items.map((item) => `${item.attributeName}: ${item.value}`).join(", ");
}
