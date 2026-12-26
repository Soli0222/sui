import type { DashboardResponse } from "@sui/shared";
import type { PrismaClient } from "@sui/db";
import { DEFAULT_SETTINGS } from "@sui/shared";
import { getJstToday } from "../lib/dates";
import { buildDashboardCore, type BuildDashboardCoreInput } from "./forecast-core";

export { applyEvent, sortEvents } from "./forecast-core";

export type DashboardCoreData = Omit<BuildDashboardCoreInput, "today" | "forecastMonths" | "applyOffset">;

export async function loadDashboardCoreData(prisma: PrismaClient): Promise<DashboardCoreData> {
  const [accounts, recurringItems, creditCards, billings, loans, confirmedTransactions] = await Promise.all([
    prisma.orm.public.Account.where({ deletedAt: null })
      .orderBy([row => row.sortOrder.asc(), row => row.createdAt.asc()])
      .all(),
    prisma.orm.public.RecurringItem.where({ deletedAt: null, enabled: true })
      .orderBy([row => row.sortOrder.asc(), row => row.createdAt.asc()])
      .include("account", rows => rows.select("id", "currencyCode", "exchangeRateToJpy"))
      .include("transferToAccount", rows => rows.select("id", "currencyCode", "exchangeRateToJpy"))
      .include("amountChanges", rows => rows.orderBy(row => row.effectiveFrom.asc()))
      .all(),
    prisma.orm.public.CreditCard.where({ deletedAt: null })
      .orderBy([row => row.sortOrder.asc(), row => row.createdAt.asc()])
      .include("account", rows => rows.select("id", "currencyCode", "exchangeRateToJpy"))
      .include("assumptions", rows => rows.orderBy(row => row.sortOrder.asc()))
      .all(),
    prisma.orm.public.CreditCardBilling.include("items").all(),
    prisma.orm.public.Loan.where({ deletedAt: null })
      .orderBy([row => row.startDate.asc(), row => row.createdAt.asc()])
      .include("account", rows => rows.select("id", "currencyCode", "exchangeRateToJpy"))
      .all(),
    prisma.query(prisma.raw.sql`
      SELECT forecast_event_id AS "forecastEventId", amount
      FROM transactions
      WHERE forecast_event_id IS NOT NULL
    `.returnsRow({ forecastEventId: "pg/text@1", amount: "pg/int4@1" }).build()).toArray(),
  ]);

  return {
    accounts,
    recurringItems,
    creditCards,
    billings,
    loans,
    confirmedTransactions,
  };
}

export async function buildDashboard(
  prisma: PrismaClient,
  options?: { forecastMonths?: number; applyOffset?: boolean },
): Promise<DashboardResponse> {
  const today = getJstToday();
  const applyOffset = options?.applyOffset ?? true;
  const data = await loadDashboardCoreData(prisma);

  const forecastMonths = options?.forecastMonths ?? Number(DEFAULT_SETTINGS.forecast_months);

  return buildDashboardCore({
    ...data,
    today,
    forecastMonths,
    applyOffset,
  });
}
