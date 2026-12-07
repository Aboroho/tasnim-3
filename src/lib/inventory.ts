/** Sellable on-hand stock excludes units already moved to other inventory buckets. */
export function availableStock(balance: { onHand: number; reserved: number }): number {
  return balance.onHand - balance.reserved;
}
