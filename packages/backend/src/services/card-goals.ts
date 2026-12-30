import {
  CARD_PAYMENT_SIMULATION_NOTE,
  buildCardMonthlyReview,
  computeCardGoalProgress,
  getYearMonthEnd,
  simulateGoalPayment,
  type CardGoal,
  type CardGoalWithProgress,
  type CardMonthlyReviewResponse,
  type CardMonthlyUsage,
  type CardMonthlyUsageSaveResponse,
  type CardPaymentSimulationResponse,
} from "@sui/shared";
import type { PrismaClient } from "@sui/db";
import type { z } from "zod";
import { BadRequestError, NotFoundError } from "../lib/http";
import type { cardGoalAmountPayloadSchema, cardGoalPayloadSchema, cardPaymentSimulationPayloadSchema } from "../schemas/card-goals";

type GoalPayload = z.infer<typeof cardGoalPayloadSchema>;
type GoalAmountPayload = z.infer<typeof cardGoalAmountPayloadSchema>;
type SimulationPayload = z.infer<typeof cardPaymentSimulationPayloadSchema>;
type MonthlyUsagePayload = { amount: number; asOf: string; confirmedOn: string | null };

function dateOnly(value: Date | string): string {
  return typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

function iso(value: Date | string) {
  return typeof value === "string" ? value : value.toISOString();
}

interface GoalRecord {
  id: string;
  creditCardId: string;
  kind: CardGoal["kind"];
  name: string;
  periodStart: Date | string;
  periodEnd: Date | string;
  entryStatus: CardGoal["entryStatus"];
  entryDeadline: Date | string | null;
  tierMode: CardGoal["tierMode"];
  stepAmount: number | null;
  stepMaxCount: number | null;
  stepReward: string | null;
  conditionNote: string | null;
  sortOrder: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  tiers: Array<{ threshold: number; reward: string; sortOrder: number }>;
  amounts: Array<{ id: string; goalId: string; status: CardGoal["amounts"][number]["status"]; amount: number; asOf: Date | string; confirmedOn: Date | string | null; memo: string | null; createdAt: Date }>;
}

export function serializeCardGoal(record: GoalRecord): CardGoal {
  return {
    id: record.id,
    creditCardId: record.creditCardId,
    kind: record.kind,
    name: record.name,
    periodStart: dateOnly(record.periodStart),
    periodEnd: dateOnly(record.periodEnd),
    entryStatus: record.entryStatus,
    entryDeadline: record.entryDeadline === null ? null : dateOnly(record.entryDeadline),
    tierMode: record.tierMode,
    tiers: [...record.tiers].sort((a, b) => a.sortOrder - b.sortOrder).map(({ threshold, reward }) => ({ threshold, reward })),
    stepAmount: record.stepAmount,
    stepMaxCount: record.stepMaxCount,
    stepReward: record.stepReward,
    conditionNote: record.conditionNote,
    sortOrder: record.sortOrder,
    amounts: [...record.amounts]
      .map((amount) => ({
        id: amount.id,
        goalId: amount.goalId,
        status: amount.status,
        amount: amount.amount,
        asOf: dateOnly(amount.asOf),
        confirmedOn: amount.confirmedOn === null ? null : dateOnly(amount.confirmedOn),
        memo: amount.memo,
        createdAt: iso(amount.createdAt),
      }))
      .sort((a, b) => a.asOf.localeCompare(b.asOf) || a.createdAt.localeCompare(b.createdAt)),
    deletedAt: record.deletedAt ? iso(record.deletedAt) : null,
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
  };
}

interface UsageRecord {
  id: string;
  creditCardId: string;
  yearMonth: string;
  status: CardMonthlyUsage["status"];
  amount: number;
  asOf: Date | string;
  confirmedOn: Date | string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function serializeMonthlyUsage(record: UsageRecord): CardMonthlyUsage {
  return {
    id: record.id,
    creditCardId: record.creditCardId,
    yearMonth: record.yearMonth,
    status: record.status,
    amount: record.amount,
    asOf: dateOnly(record.asOf),
    confirmedOn: record.confirmedOn === null ? null : dateOnly(record.confirmedOn),
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
  };
}

async function loadActiveCards(db: PrismaClient) {
  return db.orm.public.CreditCard.where({ deletedAt: null })
    .orderBy([row => row.sortOrder.asc(), row => row.createdAt.asc()])
    .select("id", "name")
    .all();
}

async function loadGoals(db: PrismaClient, cardIds: Set<string>) {
  const records = await db.orm.public.CreditCardGoal.where({ deletedAt: null })
    .orderBy([row => row.sortOrder.asc(), row => row.createdAt.asc(), row => row.id.asc()])
    .include("tiers")
    .include("amounts")
    .all();
  return records.filter((record) => cardIds.has(record.creditCardId)).map((record) => serializeCardGoal(record as GoalRecord));
}

async function requireActiveCard(db: PrismaClient, creditCardId: string) {
  const card = await db.orm.public.CreditCard.where({ id: creditCardId, deletedAt: null }).select("id", "name").first();
  if (!card) throw new NotFoundError("Credit card not found");
  return card;
}

async function findGoalRecord(db: PrismaClient, id: string) {
  const record = await db.orm.public.CreditCardGoal.where({ id, deletedAt: null }).include("tiers").include("amounts").first();
  if (!record) throw new NotFoundError("Card goal not found");
  const card = await db.orm.public.CreditCard.where({ id: record.creditCardId, deletedAt: null }).select("id", "name").first();
  if (!card) throw new NotFoundError("Card goal not found");
  return { goal: serializeCardGoal(record as GoalRecord), card };
}

function withProgress(goal: CardGoal, creditCardName: string, today: string): CardGoalWithProgress {
  return { ...goal, creditCardName, progress: computeCardGoalProgress(goal, goal.amounts, { referenceDate: today }) };
}

export async function listCardGoals(db: PrismaClient, today: string, creditCardId?: string): Promise<CardGoalWithProgress[]> {
  const cards = await loadActiveCards(db);
  const names = new Map(cards.map((card) => [card.id, card.name]));
  const goals = await loadGoals(db, new Set(names.keys()));
  const order = new Map(cards.map((card, index) => [card.id, index]));
  return goals
    .filter((goal) => creditCardId === undefined || goal.creditCardId === creditCardId)
    .sort((a, b) => (order.get(a.creditCardId) ?? 0) - (order.get(b.creditCardId) ?? 0))
    .map((goal) => withProgress(goal, names.get(goal.creditCardId) ?? "", today));
}

export async function getCardGoal(db: PrismaClient, id: string, today: string) {
  const { goal, card } = await findGoalRecord(db, id);
  return withProgress(goal, card.name, today);
}

function goalData(body: GoalPayload) {
  return {
    creditCardId: body.creditCardId,
    kind: body.kind,
    name: body.name,
    periodStart: body.periodStart,
    periodEnd: body.periodEnd,
    entryStatus: body.entryStatus,
    entryDeadline: body.entryDeadline,
    tierMode: body.tierMode,
    stepAmount: body.stepAmount,
    stepMaxCount: body.stepMaxCount,
    stepReward: body.stepReward,
    conditionNote: body.conditionNote,
    sortOrder: body.sortOrder,
  };
}

function tierRows(body: GoalPayload) {
  return [...body.tiers]
    .sort((a, b) => a.threshold - b.threshold)
    .map((tier, sortOrder) => ({ threshold: tier.threshold, reward: tier.reward, sortOrder }));
}

export async function createCardGoal(db: PrismaClient, body: GoalPayload, today: string) {
  await requireActiveCard(db, body.creditCardId);
  const id = await db.transaction(async (tx) => {
    const created = await tx.orm.public.CreditCardGoal.create(goalData(body));
    const tiers = tierRows(body).map((tier) => ({ ...tier, goalId: created.id }));
    if (tiers.length) await tx.orm.public.CreditCardGoalTier.createAndCount(tiers);
    return created.id;
  });
  return getCardGoal(db, id, today);
}
export async function updateCardGoal(db: PrismaClient, id: string, body: GoalPayload, today: string) {
  const { goal } = await findGoalRecord(db, id);
  await requireActiveCard(db, body.creditCardId);
  const earliest = goal.amounts.reduce<string | null>((min, amount) => (min === null || amount.asOf < min ? amount.asOf : min), null);
  if (earliest !== null && earliest < body.periodStart) {
    throw new BadRequestError("記録済みの基準日より後に利用期間の開始日を移せません");
  }
  await db.transaction(async (tx) => {
    await tx.orm.public.CreditCardGoal.where({ id }).updateFirst(goalData(body));
    await tx.orm.public.CreditCardGoalTier.where({ goalId: id }).deleteAndCount();
    const tiers = tierRows(body).map((tier) => ({ ...tier, goalId: id }));
    if (tiers.length) await tx.orm.public.CreditCardGoalTier.createAndCount(tiers);
  });
  return getCardGoal(db, id, today);
}

export async function deleteCardGoal(db: PrismaClient, id: string) {
  await findGoalRecord(db, id);
  await db.orm.public.CreditCardGoal.where({ id }).updateFirst({ deletedAt: new Date() });
}

export async function addCardGoalAmount(db: PrismaClient, id: string, body: GoalAmountPayload, today: string) {
  const { goal } = await findGoalRecord(db, id);
  if (body.asOf < goal.periodStart) throw new BadRequestError("基準日は利用期間の開始日以降にしてください");
  if (body.asOf > today) throw new BadRequestError("基準日に未来の日付は指定できません");
  if (body.confirmedOn !== null && body.confirmedOn > today) throw new BadRequestError("確認日に未来の日付は指定できません");
  await db.orm.public.CreditCardGoalAmount.create({
    goalId: id,
    status: body.status,
    amount: body.amount,
    asOf: body.asOf,
    confirmedOn: body.confirmedOn,
    memo: body.memo,
  });
  return getCardGoal(db, id, today);
}

export async function deleteCardGoalAmount(db: PrismaClient, id: string, amountId: string, today: string) {
  await findGoalRecord(db, id);
  const deleted = await db.orm.public.CreditCardGoalAmount.where({ id: amountId, goalId: id }).deleteAndCount();
  if (!deleted) throw new NotFoundError("Card goal amount not found");
  return getCardGoal(db, id, today);
}

export async function simulateCardPayment(db: PrismaClient, body: SimulationPayload, today: string): Promise<CardPaymentSimulationResponse> {
  const date = body.date ?? today;
  const cards = await loadActiveCards(db);
  const requested = body.creditCardIds ? new Set(body.creditCardIds) : null;
  if (requested) {
    const known = new Set(cards.map((card) => card.id));
    if ([...requested].some((cardId) => !known.has(cardId))) throw new NotFoundError("Credit card not found");
  }
  const targetCards = cards.filter((card) => requested === null || requested.has(card.id));
  const goals = await loadGoals(db, new Set(targetCards.map((card) => card.id)));
  return {
    amount: body.amount,
    date,
    note: CARD_PAYMENT_SIMULATION_NOTE,
    cards: targetCards.map((card) => ({
      creditCardId: card.id,
      creditCardName: card.name,
      goals: goals
        .filter((goal) => goal.creditCardId === card.id)
        .map((goal) => simulateGoalPayment(goal, goal.amounts, { amount: body.amount, date, today })),
    })),
  };
}

async function loadUsages(db: PrismaClient, yearMonth: string) {
  const records = await db.orm.public.CreditCardMonthlyUsage.where({ yearMonth })
    .orderBy([row => row.creditCardId.asc(), row => row.status.asc()])
    .all();
  return records.map((record) => serializeMonthlyUsage(record as UsageRecord));
}

export async function listMonthlyUsages(db: PrismaClient, yearMonth: string) {
  const cards = await loadActiveCards(db);
  const order = new Map(cards.map((card, index) => [card.id, index]));
  return (await loadUsages(db, yearMonth))
    .filter((usage) => order.has(usage.creditCardId))
    .sort((a, b) => (order.get(a.creditCardId) ?? 0) - (order.get(b.creditCardId) ?? 0) || a.status.localeCompare(b.status));
}

export async function buildMonthlyReview(db: PrismaClient, yearMonth: string, today: string): Promise<CardMonthlyReviewResponse> {
  const cards = await loadActiveCards(db);
  const goals = await loadGoals(db, new Set(cards.map((card) => card.id)));
  const usages = await loadUsages(db, yearMonth);
  return {
    yearMonth,
    monthEnd: getYearMonthEnd(yearMonth),
    cards: buildCardMonthlyReview(cards.map((card) => ({
      id: card.id,
      name: card.name,
      goals: goals.filter((goal) => goal.creditCardId === card.id),
      usages: usages.filter((usage) => usage.creditCardId === card.id),
    })), yearMonth, today),
  };
}

export async function saveMonthlyUsage(
  db: PrismaClient,
  creditCardId: string,
  yearMonth: string,
  status: CardMonthlyUsage["status"],
  body: MonthlyUsagePayload,
  today: string,
): Promise<CardMonthlyUsageSaveResponse> {
  await requireActiveCard(db, creditCardId);
  if (body.asOf < `${yearMonth}-01`) throw new BadRequestError("基準日は利用月の初日以降にしてください");
  if (body.asOf > today) throw new BadRequestError("基準日に未来の日付は指定できません");
  if (body.confirmedOn !== null && body.confirmedOn > today) throw new BadRequestError("確認日に未来の日付は指定できません");
  return db.transaction(async (tx) => {
    // Serialize the read/compare/write even when this key has no row yet.
    await tx.execute(tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${creditCardId}:${yearMonth}:${status}`}, 0))`.affectedCount().build());
    const existing = await tx.orm.public.CreditCardMonthlyUsage.where({ creditCardId, yearMonth, status }).first();
    // An older basis date must not roll back a newer stored figure; the same date is a correction.
    if (existing && dateOnly(existing.asOf) > body.asOf) {
      return { usage: serializeMonthlyUsage(existing as UsageRecord), applied: false };
    }
    const saved = existing
      ? await tx.orm.public.CreditCardMonthlyUsage.where({ id: existing.id }).updateFirst({ amount: body.amount, asOf: body.asOf, confirmedOn: body.confirmedOn })
      : await tx.orm.public.CreditCardMonthlyUsage.create({ creditCardId, yearMonth, status, amount: body.amount, asOf: body.asOf, confirmedOn: body.confirmedOn });
    if (!saved) throw new NotFoundError("Monthly usage not found");
    return { usage: serializeMonthlyUsage(saved as UsageRecord), applied: true };
  });
}

export async function deleteMonthlyUsage(db: PrismaClient, creditCardId: string, yearMonth: string, status: CardMonthlyUsage["status"]) {
  await requireActiveCard(db, creditCardId);
  const deleted = await db.orm.public.CreditCardMonthlyUsage.where({ creditCardId, yearMonth, status }).deleteAndCount();
  if (!deleted) throw new NotFoundError("Monthly usage not found");
}
