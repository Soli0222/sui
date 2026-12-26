import { amountChangeSchema, createPayloadSchema, updatePayloadSchema } from "../schemas/recurring-items";
import { Hono } from "hono";
import { z } from "zod";
import { type RecurringItem } from "@sui/db";
import { isOneTimeSchedule, resolveDatedAmount } from "@sui/shared";
import { normalizeCurrencyCode } from "../lib/currency";
import { getJstToday, isDateString } from "../lib/dates";
import { prisma } from "../lib/db";
import { hasSqlState } from "../lib/sql-state";
import { BadRequestError, badRequest, handleRouteError, notFound } from "../lib/http";


type RecurringPayload = z.infer<typeof createPayloadSchema> | z.infer<typeof updatePayloadSchema>;

type RecurringItemRecord = Pick<RecurringItem, "recurrence" | "interval" | "dayOfMonth" | "dayOfWeek">;

function resolveRecurringFields(body: RecurringPayload, existing?: RecurringItemRecord) {
  const inferredRecurrence =
    body.dayOfWeek != null ? "weekly" : body.dayOfMonth != null ? "monthly" : undefined;
  const recurrence = body.recurrence ?? inferredRecurrence ?? existing?.recurrence ?? "monthly";
  const interval = body.interval ?? existing?.interval ?? 1;

  if (recurrence === "weekly") {
    return {
      recurrence,
      interval,
      dayOfMonth: null,
      dayOfWeek: body.dayOfWeek ?? existing?.dayOfWeek ?? null,
    };
  }

  return {
    recurrence,
    interval,
    dayOfMonth: body.dayOfMonth ?? existing?.dayOfMonth ?? null,
    dayOfWeek: null,
  };
}

function validateRecurringFields(body: RecurringPayload, existing?: RecurringItemRecord): string | null {
  const { recurrence, interval, dayOfMonth, dayOfWeek } = resolveRecurringFields(body, existing);

  if (body.dayOfMonth != null && body.dayOfWeek != null) {
    return "dayOfMonth and dayOfWeek are mutually exclusive";
  }

  if (interval > 1 && body.startDate === null) {
    return "startDate is required when interval is greater than 1";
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

function isOptionalDateString(value: string | null) {
  return value === null || isDateString(value);
}

function validatePeriod(startDate: string | null, endDate: string | null) {
  if (!isOptionalDateString(startDate)) {
    return "startDate must be YYYY-MM-DD or null";
  }

  if (!isOptionalDateString(endDate)) {
    return "endDate must be YYYY-MM-DD or null";
  }

  if (startDate && endDate && startDate > endDate) {
    return "startDate must be less than or equal to endDate";
  }

  return null;
}

type AmountChangeRecord = { id: string; recurringItemId: string; effectiveFrom: string; amount: number; createdAt: Date; updatedAt: Date };

function serializeAmountChange(change: AmountChangeRecord) {
  return { ...change, effectiveFrom: change.effectiveFrom };
}

function isOneTimeItem(item: RecurringItem) {
  return isOneTimeSchedule({ ...item, startDate: item.startDate, endDate: item.endDate });
}

function amountChangeError(c: Parameters<typeof badRequest>[0], error: unknown) {
  if (hasSqlState(error, "23505")) {
    return c.json({ error: "An amount change already exists for this date" }, 409);
  }
  return handleRouteError(c, error);
}

function serializeRecurringItem<T extends { startDate: string | null; endDate: string | null; amount: number; amountChanges: AmountChangeRecord[] }>(item: T) {
  const amountChanges = item.amountChanges.map(serializeAmountChange);
  return {
    ...item,
    amountChanges,
    effectiveAmount: resolveDatedAmount(item.amount, amountChanges, getJstToday()),
    startDate: item.startDate,
    endDate: item.endDate,
  };
}

function buildRecurringItemData(
  body: RecurringPayload,
  existing?: RecurringItemRecord,
) {
  const { recurrence, interval, dayOfMonth, dayOfWeek } = resolveRecurringFields(body, existing);
  return {
    name: body.name,
    type: body.type,
    amount: body.amount,
    recurrence,
    interval,
    dayOfMonth,
    dayOfWeek,
    startDate: body.startDate ?? null,
    endDate: body.endDate ?? null,
    accountId: body.accountId ?? null,
    transferToAccountId: body.type === "transfer" ? (body.transferToAccountId ?? null) : null,
    enabled: body.enabled,
    sortOrder: body.sortOrder,
    ...(body.dateShiftPolicy !== undefined ? { dateShiftPolicy: body.dateShiftPolicy } : {}),
  };
}

async function validateRecurringPayload(body: RecurringPayload, existing?: RecurringItemRecord) {
  const fieldError = validateRecurringFields(body, existing);
  if (fieldError) {
    return fieldError;
  }

  if (body.type !== "transfer") {
    if (body.transferToAccountId) {
      return "transferToAccountId is only allowed for transfer";
    }
    if (!body.accountId) {
      return "accountId is required";
    }
    const account = await prisma.orm.public.Account.where({ id: body.accountId, deletedAt: null }).first();
    if (!account) {
      return "Account not found";
    }
    return null;
  }

  if (!body.accountId && !body.transferToAccountId) {
    return "accountId or transferToAccountId is required for transfer";
  }

  if (body.accountId && body.accountId === body.transferToAccountId) {
    return "transfer accounts must be different";
  }

  if (body.accountId && body.transferToAccountId) {
    const [sourceAccount, destinationAccount] = await Promise.all([
      prisma.orm.public.Account.where({ id: body.accountId, deletedAt: null }).first(),
      prisma.orm.public.Account.where({ id: body.transferToAccountId, deletedAt: null }).first(),
    ]);
    if (!sourceAccount) {
      return "Source account not found";
    }
    if (!destinationAccount) {
      return "Destination account not found";
    }
    if (
      normalizeCurrencyCode(sourceAccount.currencyCode) !==
      normalizeCurrencyCode(destinationAccount.currencyCode)
    ) {
      throw new BadRequestError("Cross-currency transfers are not supported");
    }

    return null;
  }

  if (body.accountId) {
    const sourceAccount = await prisma.orm.public.Account.where({
      id: body.accountId,
      deletedAt: null,
    }).first();
    if (!sourceAccount) {
      return "Source account not found";
    }
    return null;
  }

  if (body.transferToAccountId) {
    const destinationAccount = await prisma.orm.public.Account.where({
      id: body.transferToAccountId,
      deletedAt: null,
    }).first();
    if (!destinationAccount) {
      return "Destination account not found";
    }
  }

  return null;
}

export const recurringItemsRoutes = new Hono()
  .get("/", async (c) => {
    const items = await prisma.orm.public.RecurringItem.where({ deletedAt: null })
      .orderBy([row => row.sortOrder.asc(), row => row.createdAt.asc()])
      .include("account")
      .include("transferToAccount")
      .include("amountChanges", rows => rows.orderBy(row => row.effectiveFrom.asc()))
      .all();
    return c.json(items.map(serializeRecurringItem));
  })
  .get("/:id", async (c) => {
    const item = await prisma.orm.public.RecurringItem.where({ id: c.req.param("id"), deletedAt: null })
      .include("account")
      .include("transferToAccount")
      .include("amountChanges", rows => rows.orderBy(row => row.effectiveFrom.asc()))
      .first();
    if (!item) return notFound(c, "Recurring item not found");
    return c.json(serializeRecurringItem(item));
  })
  .post("/", async (c) => {
    try {
      const body = createPayloadSchema.parse(await c.req.json());
      const periodError = validatePeriod(body.startDate, body.endDate);
      if (periodError) {
        return badRequest(c, periodError);
      }
      const validationError = await validateRecurringPayload(body);
      if (validationError) {
        return badRequest(c, validationError);
      }

      const item = await prisma.orm.public.RecurringItem.include("account")
        .include("transferToAccount")
        .include("amountChanges")
        .create(buildRecurringItemData(body));
      return c.json(serializeRecurringItem(item), 201);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .put("/:id", async (c) => {
    try {
      const body = updatePayloadSchema.parse(await c.req.json());
      const periodError = validatePeriod(body.startDate, body.endDate);
      if (periodError) {
        return badRequest(c, periodError);
      }

      const item = await prisma.transaction(async (tx) => {
        const existing = await tx.orm.public.RecurringItem.where({
          id: c.req.param("id"),
          deletedAt: null,
        }).first();
        if (!existing) return null;
        if (body.startDate) {
          const earlierChange = await tx.orm.public.RecurringItemAmountChange.where({
            recurringItemId: existing.id,
          })
            .where(row => row.effectiveFrom.lte(body.startDate!))
            .first();
          if (earlierChange) throw new BadRequestError("startDate must be before every amount change date");
        }
        if (isOneTimeSchedule({ ...body, ...resolveRecurringFields(body, existing) }) &&
            await tx.orm.public.RecurringItemAmountChange.where({ recurringItemId: existing.id }).aggregate(a => ({ total: a.count() })).then(row => row.total) > 0) {
          throw new BadRequestError("One-time items cannot have amount changes");
        }
        const validationError = await validateRecurringPayload(body, existing);
        if (validationError) throw new BadRequestError(validationError);
        const data = buildRecurringItemData(body, existing);
        return tx.orm.public.RecurringItem.where({ id: existing.id })
          .include("account")
          .include("transferToAccount")
          .include("amountChanges", rows => rows.orderBy(row => row.effectiveFrom.asc()))
          .updateFirst(data);
      });
      if (!item) return notFound(c, "Recurring item not found");
      return c.json(serializeRecurringItem(item));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .delete("/:id", async (c) => {
    try {
      const deleted = await prisma.transaction(async (tx) => {
        const existing = await tx.orm.public.RecurringItem.where({
          id: c.req.param("id"),
          deletedAt: null,
        }).first();
        if (!existing) return 0;
        return tx.orm.public.RecurringItem.where({ id: existing.id, deletedAt: null }).updateAndCount({
          deletedAt: new Date(),
        });
      });
      if (!deleted) return notFound(c, "Recurring item not found");
      return c.body(null, 204);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .get("/:id/amount-changes", async (c) => {
    const parent = await prisma.orm.public.RecurringItem.where({
      id: c.req.param("id"),
      deletedAt: null,
    }).first();
    if (!parent) return notFound(c, "Recurring item not found");
    const changes = await prisma.orm.public.RecurringItemAmountChange.where({ recurringItemId: parent.id })
      .orderBy(row => row.effectiveFrom.asc())
      .all();
    return c.json(changes.map(serializeAmountChange));
  })
  .post("/:id/amount-changes", async (c) => {
    try {
      const body = amountChangeSchema.parse(await c.req.json());
      const parent = await prisma.orm.public.RecurringItem.where({
        id: c.req.param("id"),
        deletedAt: null,
      }).first();
      if (!parent) return notFound(c, "Recurring item not found");
      if (isOneTimeItem(parent)) return badRequest(c, "One-time items cannot have amount changes");
      if (parent.startDate && body.effectiveFrom <= parent.startDate) return badRequest(c, "effectiveFrom must be after startDate");
      const change = await prisma.orm.public.RecurringItemAmountChange.create({
        recurringItemId: parent.id,
        effectiveFrom: body.effectiveFrom,
        amount: body.amount,
      });
      return c.json(serializeAmountChange(change), 201);
    } catch (error) { return amountChangeError(c, error); }
  })
  .put("/:id/amount-changes/:changeId", async (c) => {
    try {
      const body = amountChangeSchema.parse(await c.req.json());
      const parent = await prisma.orm.public.RecurringItem.where({
        id: c.req.param("id"),
        deletedAt: null,
      }).first();
      if (!parent) return notFound(c, "Recurring item not found");
      const existing = await prisma.orm.public.RecurringItemAmountChange.where({
        id: c.req.param("changeId"),
        recurringItemId: parent.id,
      }).first();
      if (!existing) return notFound(c, "Amount change not found");
      if (isOneTimeItem(parent)) return badRequest(c, "One-time items cannot have amount changes");
      if (parent.startDate && body.effectiveFrom <= parent.startDate) return badRequest(c, "effectiveFrom must be after startDate");
      const change = await prisma.orm.public.RecurringItemAmountChange.where({ id: existing.id }).updateFirst(
        { effectiveFrom: body.effectiveFrom, amount: body.amount },
      );
      if (!change) return notFound(c, "Amount change not found");
      return c.json(serializeAmountChange(change));
    } catch (error) { return amountChangeError(c, error); }
  })
  .delete("/:id/amount-changes/:changeId", async (c) => {
    const parent = await prisma.orm.public.RecurringItem.where({
      id: c.req.param("id"),
      deletedAt: null,
    }).first();
    if (!parent) return notFound(c, "Recurring item not found");
    const result = await prisma.orm.public.RecurringItemAmountChange.where({
      id: c.req.param("changeId"),
      recurringItemId: parent.id,
    }).deleteAndCount();
    if (!result) return notFound(c, "Amount change not found");
    return c.body(null, 204);
  });
