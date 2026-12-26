import { amountChangeSchema, payloadSchema } from "../schemas/subscriptions";
import { getMonthlySummary, isValidYearMonth, resolveDatedAmount } from "@sui/shared";
import { Hono } from "hono";
import { z } from "zod";
import { type Subscription } from "@sui/db";
import { formatCurrencyFields } from "../lib/currency";
import { getJstToday, isDateString } from "../lib/dates";
import { prisma } from "../lib/db";
import { hasSqlState } from "../lib/sql-state";
import { badRequest, handleRouteError, notFound } from "../lib/http";

type SubscriptionPayload = z.infer<typeof payloadSchema>;

type SubscriptionRecord = Pick<Subscription, "recurrence" | "interval" | "dayOfMonth" | "dayOfWeek" | "currencyCode" | "exchangeRateToJpy">;

function resolveSubscriptionFields(body: SubscriptionPayload, existing?: SubscriptionRecord) {
  const inferredRecurrence =
    body.dayOfWeek != null
      ? "weekly"
      : body.dayOfMonth != null || body.interval != null
        ? "monthly"
        : undefined;
  const recurrence = body.recurrence ?? inferredRecurrence ?? existing?.recurrence ?? "monthly";

  if (recurrence === "weekly") {
    return {
      recurrence,
      interval: body.interval ?? existing?.interval ?? 1,
      dayOfMonth: null,
      dayOfWeek: body.dayOfWeek ?? existing?.dayOfWeek ?? null,
    };
  }

  return {
    recurrence,
    interval: body.interval ?? existing?.interval ?? 1,
    dayOfMonth: body.dayOfMonth ?? existing?.dayOfMonth ?? null,
    dayOfWeek: null,
  };
}

function validateSubscriptionFields(body: SubscriptionPayload, existing?: SubscriptionRecord): string | null {
  const { recurrence, dayOfMonth, dayOfWeek } = resolveSubscriptionFields(body, existing);

  if (body.dayOfMonth != null && body.dayOfWeek != null) {
    return "dayOfMonth and dayOfWeek are mutually exclusive";
  }

  if (recurrence === "monthly") {
    if (dayOfMonth == null) {
      return "dayOfMonth is required for monthly recurrence";
    }
    if (body.dayOfWeek != null) {
      return "dayOfWeek must be null for monthly recurrence";
    }
    return null;
  }

  if (dayOfWeek == null) {
    return "dayOfWeek is required for weekly recurrence";
  }
  if (body.dayOfMonth != null) {
    return "dayOfMonth must be null for weekly recurrence";
  }
  return null;
}

function validatePeriod(startDate: string, endDate: string | null | undefined) {
  if (!isDateString(startDate)) {
    return "startDate must be YYYY-MM-DD";
  }

  if (endDate !== undefined && endDate !== null && !isDateString(endDate)) {
    return "endDate must be YYYY-MM-DD or null";
  }

  if (endDate && startDate > endDate) {
    return "startDate must be less than or equal to endDate";
  }

  return null;
}

function normalizeOptionalText(value: string | null | undefined) {
  if (value === undefined || value === null) {
    return null;
  }

  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

type AmountChangeRecord = { id: string; subscriptionId: string; effectiveFrom: string; amount: number; createdAt: Date; updatedAt: Date };

function serializeAmountChange(change: AmountChangeRecord) {
  return { ...change, createdAt: change.createdAt.toISOString(), updatedAt: change.updatedAt.toISOString() };
}

function amountChangeError(c: Parameters<typeof badRequest>[0], error: unknown) {
  if (hasSqlState(error, "23505")) {
    return c.json({ error: "An amount change already exists for this date" }, 409);
  }
  return handleRouteError(c, error);
}

function serializeSubscription<T extends { startDate: string; endDate: string | null; amount: number; amountChanges: AmountChangeRecord[]; currencyCode: string; exchangeRateToJpy: number; exchangeRateUpdatedAt: Date; deletedAt: Date | null; createdAt: Date; updatedAt: Date }>(subscription: T) {
  const normalized = formatCurrencyFields(subscription);
  const amountChanges = normalized.amountChanges.map(serializeAmountChange);
  return {
    ...normalized,
    amountChanges,
    effectiveAmount: resolveDatedAmount(normalized.amount, amountChanges, getJstToday()),
    startDate: normalized.startDate,
    endDate: normalized.endDate,
    exchangeRateUpdatedAt: normalized.exchangeRateUpdatedAt.toISOString(),
    deletedAt: normalized.deletedAt?.toISOString() ?? null,
    createdAt: normalized.createdAt.toISOString(),
    updatedAt: normalized.updatedAt.toISOString(),
  };
}

function buildSubscriptionData(body: SubscriptionPayload, existing?: SubscriptionRecord) {
  const { recurrence, interval, dayOfMonth, dayOfWeek } = resolveSubscriptionFields(body, existing);
  return {
    name: body.name,
    amount: body.amount,
    currencyCode: body.currencyCode,
    exchangeRateToJpy: body.exchangeRateToJpy,
    recurrence,
    interval,
    startDate: body.startDate,
    dayOfMonth,
    dayOfWeek,
    endDate: body.endDate ?? null,
    paymentSource: normalizeOptionalText(body.paymentSource),
  };
}

export const subscriptionsRoutes = new Hono()
  .get("/", async (c) => {
    const subscriptions = await prisma.orm.public.Subscription.where({ deletedAt: null })
      .orderBy(row => row.createdAt.asc())
      .include("amountChanges", rows => rows.orderBy(row => row.effectiveFrom.asc()))
      .all();
    return c.json(subscriptions.map(serializeSubscription));
  })
  .get("/monthly/:yearMonth", async (c) => {
    const yearMonth = c.req.param("yearMonth");
    if (!isValidYearMonth(yearMonth)) return badRequest(c, "yearMonth must be YYYY-MM");
    const subscriptions = await prisma.orm.public.Subscription.where({ deletedAt: null })
      .orderBy(row => row.createdAt.asc())
      .include("amountChanges", rows => rows.orderBy(row => row.effectiveFrom.asc()))
      .all();
    return c.json(getMonthlySummary(subscriptions.map(serializeSubscription), yearMonth));
  })
  .get("/:id", async (c) => {
    const subscription = await prisma.orm.public.Subscription.where({
      id: c.req.param("id"),
      deletedAt: null,
    })
      .include("amountChanges", rows => rows.orderBy(row => row.effectiveFrom.asc()))
      .first();
    if (!subscription) return notFound(c, "Subscription not found");
    return c.json(serializeSubscription(subscription));
  })
  .post("/", async (c) => {
    try {
      const body = payloadSchema.parse(await c.req.json());
      const periodError = validatePeriod(body.startDate, body.endDate);
      if (periodError) {
        return badRequest(c, periodError);
      }
      const fieldError = validateSubscriptionFields(body);
      if (fieldError) {
        return badRequest(c, fieldError);
      }

      const subscription = await prisma.orm.public.Subscription.include("amountChanges").create(
        buildSubscriptionData(body),
      );
      return c.json(serializeSubscription(subscription), 201);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .put("/:id", async (c) => {
    try {
      const body = payloadSchema.parse(await c.req.json());
      const periodError = validatePeriod(body.startDate, body.endDate);
      if (periodError) {
        return badRequest(c, periodError);
      }

      const existing = await prisma.orm.public.Subscription.where({
        id: c.req.param("id"),
        deletedAt: null,
      }).first();
      if (!existing) {
        return notFound(c, "Subscription not found");
      }

      const fieldError = validateSubscriptionFields(body, existing);
      if (fieldError) {
        return badRequest(c, fieldError);
      }

      const earlierChange = await prisma.orm.public.SubscriptionAmountChange.where({
        subscriptionId: existing.id,
      })
        .where(row => row.effectiveFrom.lte(body.startDate!))
        .select("id")
        .first();
      if (earlierChange) {
        return badRequest(c, "startDate must be before every amount change date");
      }

      const baseData = buildSubscriptionData(body, existing);
      const subscription = await prisma.orm.public.Subscription.where({ id: existing.id })
        .include("amountChanges", rows => rows.orderBy(row => row.effectiveFrom.asc()))
        .updateFirst({
          ...baseData,
          exchangeRateUpdatedAt:
            baseData.currencyCode !== existing.currencyCode ||
            baseData.exchangeRateToJpy !== existing.exchangeRateToJpy
              ? new Date()
              : undefined,
        });
      if (!subscription) return notFound(c, "Subscription not found");
      return c.json(serializeSubscription(subscription));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .delete("/:id", async (c) => {
    const existing = await prisma.orm.public.Subscription.where({
      id: c.req.param("id"),
      deletedAt: null,
    }).first();
    if (!existing) {
      return notFound(c, "Subscription not found");
    }

    await prisma.orm.public.Subscription.where({ id: existing.id }).updateFirst({ deletedAt: new Date() });

    return c.body(null, 204);
  })
  .get("/:id/amount-changes", async (c) => {
    const parent = await prisma.orm.public.Subscription.where({
      id: c.req.param("id"),
      deletedAt: null,
    }).first();
    if (!parent) return notFound(c, "Subscription not found");
    const changes = await prisma.orm.public.SubscriptionAmountChange.where({ subscriptionId: parent.id })
      .orderBy(row => row.effectiveFrom.asc())
      .all();
    return c.json(changes.map(serializeAmountChange));
  })
  .post("/:id/amount-changes", async (c) => {
    try {
      const body = amountChangeSchema.parse(await c.req.json());
      const parent = await prisma.orm.public.Subscription.where({
        id: c.req.param("id"),
        deletedAt: null,
      }).first();
      if (!parent) return notFound(c, "Subscription not found");
      if (body.effectiveFrom <= parent.startDate) {
        return badRequest(c, "effectiveFrom must be after subscription startDate");
      }
      const change = await prisma.orm.public.SubscriptionAmountChange.create({
        subscriptionId: parent.id,
        effectiveFrom: body.effectiveFrom,
        amount: body.amount,
      });
      return c.json(serializeAmountChange(change), 201);
    } catch (error) { return amountChangeError(c, error); }
  })
  .put("/:id/amount-changes/:changeId", async (c) => {
    try {
      const body = amountChangeSchema.parse(await c.req.json());
      const parent = await prisma.orm.public.Subscription.where({
        id: c.req.param("id"),
        deletedAt: null,
      }).first();
      if (!parent) return notFound(c, "Subscription not found");
      const existing = await prisma.orm.public.SubscriptionAmountChange.where({
        id: c.req.param("changeId"),
        subscriptionId: parent.id,
      }).first();
      if (!existing) return notFound(c, "Amount change not found");
      if (body.effectiveFrom <= parent.startDate) {
        return badRequest(c, "effectiveFrom must be after subscription startDate");
      }
      const change = await prisma.orm.public.SubscriptionAmountChange.where({ id: existing.id }).updateFirst({
        effectiveFrom: body.effectiveFrom,
        amount: body.amount,
      });
      if (!change) return notFound(c, "Amount change not found");
      return c.json(serializeAmountChange(change));
    } catch (error) { return amountChangeError(c, error); }
  })
  .delete("/:id/amount-changes/:changeId", async (c) => {
    const parent = await prisma.orm.public.Subscription.where({
      id: c.req.param("id"),
      deletedAt: null,
    }).first();
    if (!parent) return notFound(c, "Subscription not found");
    const result = await prisma.orm.public.SubscriptionAmountChange.where({
      id: c.req.param("changeId"),
      subscriptionId: parent.id,
    }).deleteAndCount();
    if (result === 0) return notFound(c, "Amount change not found");
    return c.body(null, 204);
  });
