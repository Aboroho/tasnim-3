/** Bangladesh mobile normalisation: 01XXXXXXXXX (11 digits). */
export function normalizeBdPhone(input: string): string | null {
  const digits = input.replace(/[^\d]/g, "");
  if (digits.length === 11 && digits.startsWith("01")) return digits;
  if (digits.length === 13 && digits.startsWith("8801")) return digits.slice(2);
  if (digits.length === 10 && digits.startsWith("1")) return `0${digits}`;
  return null;
}

export function isValidBdPhone(input: string): boolean {
  return normalizeBdPhone(input) !== null;
}

export function formatBdPhone(input: string | null | undefined): string {
  if (!input) return "—";
  const normalized = normalizeBdPhone(input);
  return normalized ?? input;
}
