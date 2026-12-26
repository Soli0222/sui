import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@sui/db";
import { buildCreditCardAssumptionSuggestion } from "./credit-card-assumptions";

function createMockPrisma(
  billings: Array<{ yearMonth: string; items: Array<{ amount: number }> }>,
) {
  const query = {
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    include: vi.fn().mockReturnThis(),
    all: vi.fn().mockResolvedValue(billings),
  };
  return { orm: { public: { CreditCardBilling: query } } } as unknown as PrismaClient;
}

describe("buildCreditCardAssumptionSuggestion", () => {
  it("suggests the arithmetic average for a divisible sum", async () => {
    const prisma = createMockPrisma([
      { yearMonth: "2026-01", items: [{ amount: 10000 }] },
      { yearMonth: "2026-02", items: [{ amount: 30000 }] },
      { yearMonth: "2026-03", items: [{ amount: 20000 }] },
    ]);

    const result = await buildCreditCardAssumptionSuggestion(prisma, {
      creditCardId: "card-1",
      currentYearMonth: "2026-06",
      months: 6,
    });

    expect(result).toEqual({
      creditCardId: "card-1",
      method: "average",
      months: 6,
      sampleCount: 3,
      sourceYearMonths: ["2026-01", "2026-02", "2026-03"],
      suggestedAmount: 20000,
    });
  });

  it("ceils a fractional average to 1 yen", async () => {
    const prisma = createMockPrisma([
      { yearMonth: "2026-02", items: [{ amount: 10000 }] },
      { yearMonth: "2026-04", items: [{ amount: 20000 }] },
      { yearMonth: "2026-05", items: [{ amount: 30001 }] },
    ]);

    const result = await buildCreditCardAssumptionSuggestion(prisma, {
      creditCardId: "card-1",
      currentYearMonth: "2026-06",
      months: 6,
    });

    expect(result.suggestedAmount).toBe(20001);
  });

  it("returns the single sample as the suggestion", async () => {
    const prisma = createMockPrisma([{ yearMonth: "2026-04", items: [{ amount: 15000 }] }]);

    const result = await buildCreditCardAssumptionSuggestion(prisma, {
      creditCardId: "card-1",
      currentYearMonth: "2026-06",
      months: 6,
    });

    expect(result.suggestedAmount).toBe(15000);
    expect(result.sampleCount).toBe(1);
  });

  it("returns null when there are no samples", async () => {
    const prisma = createMockPrisma([]);

    const result = await buildCreditCardAssumptionSuggestion(prisma, {
      creditCardId: "card-1",
      currentYearMonth: "2026-06",
      months: 6,
    });

    expect(result.suggestedAmount).toBeNull();
    expect(result.sampleCount).toBe(0);
    expect(result.sourceYearMonths).toEqual([]);
  });

  it("queries the expected range and keeps positive amounts only", async () => {
    const prisma = createMockPrisma([]);

    await buildCreditCardAssumptionSuggestion(prisma, {
      creditCardId: "card-1",
      currentYearMonth: "2026-06",
      months: 6,
    });

    const query = prisma.orm.public.CreditCardBilling;
    const yearMonth = { gte: vi.fn(), lt: vi.fn(), asc: vi.fn() };
    for (const [filter] of vi.mocked(query.where).mock.calls as unknown[][]) {
      if (typeof filter === "function") filter({ yearMonth });
    }
    expect(yearMonth.gte).toHaveBeenCalledWith("2025-12");
    expect(yearMonth.lt).toHaveBeenCalledWith("2026-06");
    const items = { where: vi.fn().mockReturnThis(), select: vi.fn() };
    const [, include] = vi.mocked(query.include).mock.calls[0];
    expect(query.include).toHaveBeenCalledWith("items", expect.any(Function));
    if (typeof include === "function") include(items as never);
    expect(items.where).toHaveBeenCalledWith({ creditCardId: "card-1" });
    const gt = vi.fn();
    items.where.mock.calls[1][0]({ amount: { gt } });
    expect(gt).toHaveBeenCalledWith(0);
  });
});
