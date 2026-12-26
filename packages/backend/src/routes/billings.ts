import { payloadSchema } from "../schemas/billings";
import { Hono } from "hono";
import { prisma } from "../lib/db";
import { getCurrentYearMonth, getJstToday, isDateString, isYearMonth } from "../lib/dates";
import { badRequest, handleRouteError } from "../lib/http";
import { getBillingMonthOffset, resolveBillingAmount, resolveCreditCardClosingDate } from "../services/billings";

export const billingsRoutes = new Hono()
  .get("/", async (c) => {
    const month = c.req.query("month");
    if (!month || !isYearMonth(month)) {
      return badRequest(c, "month query must be YYYY-MM");
    }

    const [billing, cards] = await Promise.all([
      prisma.orm.public.CreditCardBilling.where({ yearMonth: month }).include("items").first(),
      prisma.orm.public.CreditCard.where({ deletedAt: null })
        .include("assumptions", rows => rows.orderBy(row => row.sortOrder.asc()))
        .all(),
    ]);

    const total = billing?.items.reduce((sum, item) => sum + item.amount, 0) ?? 0;
    const today = getJstToday();
    const currentYearMonth = getCurrentYearMonth(today);
    const monthOffset = getBillingMonthOffset(currentYearMonth, month);
    const resolvedItems = cards.map((card) => {
      const closingDate = resolveCreditCardClosingDate({ yearMonth: month, closingDay: card.closingDay, settlementDay: card.settlementDay });
      return resolveBillingAmount({
        actualAmount: billing?.items.find((item) => item.creditCardId === card.id)?.amount ?? null,
        assumptions: card.assumptions,
        yearMonth: month,
        monthOffset,
        ...(closingDate ? { useSafetyValve: today <= closingDate } : {}),
      });
    });
    const appliedTotal = resolvedItems.reduce((sum, item) => sum + item.amount, 0);

    const hasAnyActual = (billing?.items.length ?? 0) > 0;
    const safetyValveActive = resolvedItems.some((item) => item.safetyValveApplied);
    const sourceType = safetyValveActive ? "safety-valve" : hasAnyActual ? "actual" : resolvedItems.some((item) => item.sourceType === "assumption") ? "assumption" : "none";

    return c.json({
      yearMonth: month,
      settlementDate: billing?.settlementDate ?? null,
      resolvedSettlementDate: billing?.settlementDate ?? null,
      items:
        billing?.items.map((item) => ({
          creditCardId: item.creditCardId,
          amount: item.amount,
        })) ?? [],
      total,
      appliedTotal,
      safetyValveActive,
      sourceType,
      monthOffset,
    });
  })
  .put("/:yearMonth", async (c) => {
    try {
      const yearMonth = c.req.param("yearMonth");
      if (!isYearMonth(yearMonth)) {
        return badRequest(c, "yearMonth must be YYYY-MM");
      }

      const body = payloadSchema.parse(await c.req.json());
      if (body.settlementDate && !isDateString(body.settlementDate)) {
        return badRequest(c, "settlementDate must be YYYY-MM-DD");
      }

      await prisma.transaction(async tx => {
        const settlementDate = body.settlementDate ?? null;
        const billing = await tx.orm.public.CreditCardBilling.upsert({
          conflictOn: ["yearMonth"],
          create: { yearMonth, settlementDate },
          update: { settlementDate },
        });
        await tx.orm.public.CreditCardItem.where({ billingId: billing.id }).deleteAndCount();
        if (body.items.length) {
          await tx.orm.public.CreditCardItem.createAndCount(
            body.items.map(item => ({
              billingId: billing.id,
              creditCardId: item.creditCardId,
              amount: item.amount,
            })),
          );
        }
      });

      const today = getJstToday();
      const currentYearMonth = getCurrentYearMonth(today);
      const monthOffset = getBillingMonthOffset(currentYearMonth, yearMonth);
      const [updated, cards] = await Promise.all([
        prisma.orm.public.CreditCardBilling.where({ yearMonth }).include("items").firstOrThrow(),
        prisma.orm.public.CreditCard.where({ deletedAt: null })
          .include("assumptions", rows => rows.orderBy(row => row.sortOrder.asc()))
          .all(),
      ]);
      const resolvedItems = cards.map((card) => {
        const closingDate = resolveCreditCardClosingDate({ yearMonth, closingDay: card.closingDay, settlementDay: card.settlementDay });
        return resolveBillingAmount({
          actualAmount: updated.items.find((item) => item.creditCardId === card.id)?.amount ?? null,
          assumptions: card.assumptions,
          yearMonth,
          monthOffset,
          ...(closingDate ? { useSafetyValve: today <= closingDate } : {}),
        });
      });
      const safetyValveActive = resolvedItems.some((item) => item.safetyValveApplied);

      return c.json({
        yearMonth,
        settlementDate: updated.settlementDate,
        resolvedSettlementDate: updated.settlementDate,
        items: updated.items.map((item) => ({
          creditCardId: item.creditCardId,
          amount: item.amount,
        })),
        total: updated.items.reduce((sum, item) => sum + item.amount, 0),
        appliedTotal: resolvedItems.reduce((sum, item) => sum + item.amount, 0),
        safetyValveActive,
        sourceType: safetyValveActive ? "safety-valve" : updated.items.length > 0 ? "actual" : resolvedItems.some((item) => item.sourceType === "assumption") ? "assumption" : "none",
        monthOffset,
      });
    } catch (error) {
      return handleRouteError(c, error);
    }
  });
