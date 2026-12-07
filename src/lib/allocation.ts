import type { AdditionalCostType, CostAllocationMethod, Prisma } from "@/generated/prisma/client";
import { add, allocateEqually, allocateProportionally, D, money, mul } from "@/lib/money";

/** Pure allocation maths so it can be unit tested without a database. */
export function computeCostAllocations(input: {
  items: { id: string; orderedQty: number; unitCost: Prisma.Decimal | string | number; manualAmount?: string }[];
  costs: {
    amount: Prisma.Decimal | string | number;
    type: AdditionalCostType | string;
    allocationMethod: CostAllocationMethod | string;
    manualAllocations?: Record<string, string>;
    includeInValuation?: boolean;
  }[];
}): { perItem: Map<string, Prisma.Decimal>; perCost: { index: number; allocations: Map<string, Prisma.Decimal> }[] } {
  const perItem = new Map<string, Prisma.Decimal>(input.items.map((item) => [item.id, D(0)]));
  const perCost: { index: number; allocations: Map<string, Prisma.Decimal> }[] = [];

  input.costs.forEach((purchaseCost, index) => {
    const amount = money(purchaseCost.amount);
    const allocations = new Map<string, Prisma.Decimal>();

    if (purchaseCost.type === "DIRECT") {
      // Direct costs are carried on the line the user assigned them to.
      const manual = purchaseCost.manualAllocations ?? {};
      const targets = Object.entries(manual).filter(([, value]) => D(value).greaterThan(0));
      if (targets.length === 0) {
        perCost.push({ index, allocations });
        return;
      }
      const targetSum = targets.reduce((total, [, value]) => total.plus(D(value)), D(0));
      const scaled = targets.map(([, value]) => money(mul(amount, D(value).dividedBy(targetSum))));
      targets.forEach(([itemId], targetIndex) => {
        const value = scaled[targetIndex] ?? D(0);
        allocations.set(itemId, value);
        perItem.set(itemId, add(perItem.get(itemId) ?? 0, value));
      });
      perCost.push({ index, allocations });
      return;
    }

    let shares: Prisma.Decimal[] = [];
    const ids = input.items.map((item) => item.id);
    switch (purchaseCost.allocationMethod) {
      case "BY_QUANTITY":
        shares = allocateProportionally(
          amount,
          input.items.map((item) => D(item.orderedQty)),
        );
        break;
      case "EQUAL":
        shares = allocateEqually(amount, input.items.length);
        break;
      case "MANUAL": {
        const manual = purchaseCost.manualAllocations ?? {};
        const total = input.items.reduce((acc, item) => acc.plus(D(manual[item.id] ?? 0)), D(0));
        if (total.isZero()) {
          shares = allocateProportionally(
            amount,
            input.items.map((item) => money(mul(D(item.unitCost), item.orderedQty))),
          );
        } else {
          shares = input.items.map((item) => money(mul(amount, D(manual[item.id] ?? 0).dividedBy(total))));
        }
        break;
      }
      case "BY_VALUE":
      default:
        shares = allocateProportionally(
          amount,
          input.items.map((item) => money(mul(D(item.unitCost), item.orderedQty))),
        );
        break;
    }

    ids.forEach((id, itemIndex) => {
      const value = shares[itemIndex] ?? D(0);
      allocations.set(id, value);
      perItem.set(id, add(perItem.get(id) ?? 0, value));
    });

    perCost.push({ index, allocations });
  });

  return { perItem, perCost };
}

