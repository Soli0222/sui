import { assumptionSchema, createPayloadSchema, updatePayloadSchema, suggestionQuerySchema } from "../schemas/credit-cards";
import { Hono } from "hono";
import { z } from "zod";
import { prisma } from "../lib/db";
import { getCurrentYearMonth, getJstToday } from "../lib/dates";
import { badRequest, handleRouteError, notFound } from "../lib/http";
import { buildCreditCardAssumptionSuggestion } from "../services/credit-card-assumptions";
import { cardAmountStatusSchema, calendarYearMonthSchema, monthQuerySchema, parseCardMonthlyUsagePayload } from "../schemas/card-goals";
import { deleteMonthlyUsage, listMonthlyUsages, saveMonthlyUsage } from "../services/card-goals";

function monthlyUsageParams(params: Record<string, string>) {
  return z.object({
    id: z.string().uuid(),
    yearMonth: calendarYearMonthSchema,
    status: cardAmountStatusSchema,
  }).parse(params);
}

function buildCreditCardData(body: z.infer<typeof createPayloadSchema> | z.infer<typeof updatePayloadSchema>, legacyAmount: number) {
  return {
    name: body.name,
    settlementDay: body.settlementDay,
    closingDay: body.closingDay,
    accountId: body.accountId,
    assumptionAmount: legacyAmount,
    sortOrder: body.sortOrder,
    ...(body.dateShiftPolicy !== undefined ? { dateShiftPolicy: body.dateShiftPolicy } : {}),
  };
}

function assumptionRecords(periods: z.infer<typeof assumptionSchema>[]) {
  return periods.map((period, sortOrder) => ({ ...period, sortOrder }));
}

export const creditCardsRoutes = new Hono()
  .get("/", async (c) => {
    const cards = await prisma.orm.public.CreditCard.where({ deletedAt: null })
      .orderBy([row => row.sortOrder.asc(), row => row.createdAt.asc()])
      .include("account")
      .include("assumptions", rows => rows.orderBy(row => row.sortOrder.asc()))
      .all();
    return c.json(cards);
  })
  .get("/monthly-usages", async (c) => {
    try {
      const { month } = monthQuerySchema.parse({ month: c.req.query("month") });
      return c.json(await listMonthlyUsages(prisma, month));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .put("/:id/monthly-usages/:yearMonth/:status", async (c) => {
    try {
      const { id, yearMonth, status } = monthlyUsageParams(c.req.param());
      const body = parseCardMonthlyUsagePayload(status, await c.req.json());
      return c.json(await saveMonthlyUsage(prisma, id, yearMonth, status, body, getJstToday()));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .delete("/:id/monthly-usages/:yearMonth/:status", async (c) => {
    try {
      const { id, yearMonth, status } = monthlyUsageParams(c.req.param());
      await deleteMonthlyUsage(prisma, id, yearMonth, status);
      return c.body(null, 204);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .get("/:id/assumption-suggestion", async (c) => {
    try {
      const card = await prisma.orm.public.CreditCard.where({ id: c.req.param("id"), deletedAt: null })
        .select("id")
        .first();
      if (!card) {
        return notFound(c, "Credit card not found");
      }

      const query = suggestionQuerySchema.parse({
        months: c.req.query("months") ?? undefined,
      });
      const suggestion = await buildCreditCardAssumptionSuggestion(prisma, {
        creditCardId: card.id,
        currentYearMonth: getCurrentYearMonth(getJstToday()),
        months: query.months,
      });

      return c.json(suggestion);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .post("/", async (c) => {
    try {
      const body = createPayloadSchema.parse(await c.req.json());
      if (body.assumptions === undefined && body.assumptionAmount === undefined) {
        return c.json({ error: "assumptions or assumptionAmount is required" }, 400);
      }
      const periods = body.assumptions ?? [{ amount: body.assumptionAmount ?? 0, startMonth: null, endMonth: null }];
      const card = await prisma.orm.public.CreditCard.include("assumptions", rows =>
        rows.orderBy(row => row.sortOrder.asc()),
      ).create({
        ...buildCreditCardData(body, periods[0]?.amount ?? 0),
        ...(periods.length ? { assumptions: rows => rows.create(assumptionRecords(periods)) } : {}),
      });
      return c.json(card, 201);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .put("/:id", async (c) => {
    try {
      const body = updatePayloadSchema.parse(await c.req.json());
      const existing = await prisma.orm.public.CreditCard.where({ id: c.req.param("id"), deletedAt: null })
        .include("assumptions", rows => rows.orderBy(row => row.sortOrder.asc()))
        .first();
      if (!existing) {
        return notFound(c, "Credit card not found");
      }
      if (body.assumptions === undefined && body.assumptionAmount !== undefined
        && existing.assumptions.length > 1 && body.assumptionAmount !== existing.assumptionAmount) {
        return badRequest(c, "複数の仮定額を変更するには assumptions を指定してください");
      }
      const periods = body.assumptions ?? (body.assumptionAmount !== undefined && existing.assumptions.length <= 1
        ? [{ amount: body.assumptionAmount, startMonth: existing.assumptions[0]?.startMonth ?? null, endMonth: existing.assumptions[0]?.endMonth ?? null }]
        : undefined);

      const card = await prisma.orm.public.CreditCard.where({ id: existing.id })
        .include("assumptions", rows => rows.orderBy(row => row.sortOrder.asc()))
        .updateFirst({
          ...buildCreditCardData(body, periods ? (periods[0]?.amount ?? 0) : existing.assumptionAmount),
          ...(periods
            ? {
                assumptions: rows =>
                  periods.length
                    ? [rows.deleteAll(), rows.create(assumptionRecords(periods))]
                    : rows.deleteAll(),
              }
            : {}),
        });
      return c.json(card);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .delete("/:id", async (c) => {
    const existing = await prisma.orm.public.CreditCard.where({
      id: c.req.param("id"),
      deletedAt: null,
    }).first();
    if (!existing) {
      return notFound(c, "Credit card not found");
    }

    await prisma.orm.public.CreditCard.where({ id: existing.id }).updateFirst({ deletedAt: new Date() });

    return c.body(null, 204);
  });
