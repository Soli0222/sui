import type {
  CardGoalEntryState,
  CardGoalNextThreshold,
  CardGoalOverallState,
  CardGoalPeriodPhase,
  CardGoalProgress,
  CardGoalAmountSnapshot,
  CardMonthlyReviewCard,
  CardMonthlyUsageSummary,
  CardPaymentSimulationGoal,
} from "../types/api";
import type { CardAmountStatus, CardGoal, CardGoalAmount, CardGoalTier, CardMonthlyUsage } from "../types/domain";
import { getDaysInYearMonth } from "./dates";

export const CARD_GOAL_STEP_MAX_COUNT_LIMIT = 100;
export const CARD_PAYMENT_SIMULATION_NOTE = "予定の支払いが各目標の対象になると仮定した試算です。対象外の決済や集計の遅れは反映していません。";

type GoalShape = Pick<CardGoal, "kind" | "periodStart" | "periodEnd" | "entryStatus" | "entryDeadline" | "tierMode" | "tiers" | "stepAmount" | "stepMaxCount" | "stepReward">;
type AmountShape = Pick<CardGoalAmount, "status" | "amount" | "asOf" | "confirmedOn" | "createdAt">;

export function getYearMonthEnd(yearMonth: string) {
  return `${yearMonth}-${String(getDaysInYearMonth(yearMonth)).padStart(2, "0")}`;
}

/** Latest record of one status: newest basis date first, then the later recording as a correction. */
export function selectLatestGoalAmount(amounts: AmountShape[], status: CardAmountStatus, cutoff: string | null = null): CardGoalAmountSnapshot | null {
  let latest: AmountShape | null = null;
  for (const record of amounts) {
    if (record.status !== status || (cutoff !== null && record.asOf > cutoff)) continue;
    if (!latest || record.asOf > latest.asOf || (record.asOf === latest.asOf && record.createdAt >= latest.createdAt)) {
      latest = record;
    }
  }
  return latest ? { amount: latest.amount, asOf: latest.asOf, confirmedOn: latest.confirmedOn } : null;
}

function stepReward(goal: GoalShape, count: number) {
  return `${goal.stepReward ?? "特典"}（${count}回目）`;
}

/**
 * Thresholds in ascending order. An unlimited step goal is expanded only until the first
 * threshold above `coverAmount`. Large unlimited series return a bounded preview;
 * exact counts and next thresholds are computed arithmetically.
 */
export function listGoalThresholds(goal: GoalShape, coverAmount = 0): CardGoalTier[] {
  if (goal.tierMode === "fixed") {
    return [...goal.tiers].sort((a, b) => a.threshold - b.threshold);
  }
  const step = goal.stepAmount ?? 0;
  if (step <= 0) return [];
  const count = goal.stepMaxCount ?? Math.floor(Math.max(coverAmount, 0) / step) + 1;
  return Array.from({ length: Math.min(count, 100) }, (_, index) => {
    const k = count > 100 && index === 99 ? count : index + 1;
    return { threshold: step * k, reward: stepReward(goal, k) };
  });
}

function nextGoalThreshold(goal: GoalShape, amount: number): CardGoalNextThreshold | null {
  if (goal.tierMode === "fixed") return nextAbove(listGoalThresholds(goal), amount);
  const step = goal.stepAmount ?? 0;
  if (step <= 0) return null;
  const k = Math.floor(amount / step) + 1;
  if (goal.stepMaxCount !== null && k > goal.stepMaxCount) return null;
  return { threshold: step * k, reward: stepReward(goal, k), remaining: step * k - amount };
}

export function resolveGoalPeriodPhase(goal: Pick<GoalShape, "periodStart" | "periodEnd">, date: string): CardGoalPeriodPhase {
  if (date < goal.periodStart) return "upcoming";
  return date > goal.periodEnd ? "ended" : "active";
}

export function resolveGoalEntryState(goal: Pick<GoalShape, "entryStatus" | "entryDeadline">, date: string): CardGoalEntryState {
  if (goal.entryStatus !== "not_entered") return goal.entryStatus;
  return goal.entryDeadline !== null && date > goal.entryDeadline ? "entry_expired" : "entry_required";
}

function nextAbove(thresholds: CardGoalTier[], amount: number): CardGoalNextThreshold | null {
  const next = thresholds.find((tier) => tier.threshold > amount);
  return next ? { ...next, remaining: next.threshold - amount } : null;
}

export interface CardGoalProgressOptions {
  /** Date used for the usage-period phase and entry deadline. */
  referenceDate: string;
  /** Ignore amounts whose basis date is after this date (month-end reviews). */
  amountCutoff?: string | null;
}

export function computeCardGoalProgress(goal: GoalShape, amounts: AmountShape[], options: CardGoalProgressOptions): CardGoalProgress {
  const amountCutoff = options.amountCutoff ?? null;
  const provisional = selectLatestGoalAmount(amounts, "provisional", amountCutoff);
  const confirmed = selectLatestGoalAmount(amounts, "confirmed", amountCutoff);
  // The newer basis date wins; on the same day the confirmed figure is the base.
  const base = confirmed && (!provisional || confirmed.asOf >= provisional.asOf)
    ? { amount: confirmed.amount, status: "confirmed" as const }
    : provisional ? { amount: provisional.amount, status: "provisional" as const } : null;
  const cover = Math.max(base?.amount ?? 0, confirmed?.amount ?? 0);
  const thresholds = listGoalThresholds(goal, cover);
  const tierStates = thresholds.map((tier) => ({
    ...tier,
    state: confirmed && confirmed.amount >= tier.threshold
      ? "achieved" as const
      : base && base.amount >= tier.threshold ? "projected" as const : "pending" as const,
  }));
  const isLimited = goal.tierMode === "fixed" || goal.stepMaxCount !== null;
  const finalThreshold = isLimited && thresholds.length > 0 ? thresholds[thresholds.length - 1].threshold : null;
  const budgetLimit = goal.kind === "budget" ? (thresholds[0]?.threshold ?? null) : null;

  let state: CardGoalOverallState;
  if (!base) {
    state = "unrecorded";
  } else if (goal.kind === "budget") {
    if (budgetLimit === null) state = "within";
    else if (confirmed && confirmed.amount > budgetLimit) state = "over";
    else if (base.amount > budgetLimit) state = "over_projected";
    else state = "within";
  } else if (finalThreshold !== null && confirmed && confirmed.amount >= finalThreshold) {
    state = "complete";
  } else if (finalThreshold !== null && base.amount >= finalThreshold) {
    state = "final_projected";
  } else {
    state = "in_progress";
  }

  return {
    referenceDate: options.referenceDate,
    amountCutoff,
    provisional,
    confirmed,
    baseAmount: base?.amount ?? null,
    baseStatus: base?.status ?? null,
    phase: resolveGoalPeriodPhase(goal, options.referenceDate),
    entry: resolveGoalEntryState(goal, options.referenceDate),
    state,
    thresholds: tierStates,
    thresholdsComplete: goal.tierMode !== "step" || goal.stepMaxCount !== null || Math.floor(cover / (goal.stepAmount ?? 1)) + 1 <= 100,
    stepSummary: goal.tierMode === "step" && goal.stepAmount ? {
      stepAmount: goal.stepAmount,
      reward: goal.stepReward ?? "特典",
      confirmedCount: Math.min(Math.floor((confirmed?.amount ?? 0) / goal.stepAmount), goal.stepMaxCount ?? Infinity),
      projectedCount: Math.min(Math.floor((base?.amount ?? 0) / goal.stepAmount), goal.stepMaxCount ?? Infinity),
      maxCount: goal.stepMaxCount,
    } : null,
    nextThreshold: base && goal.kind !== "budget" ? nextGoalThreshold(goal, base.amount) : null,
    confirmedNextThreshold: confirmed && goal.kind !== "budget" ? nextGoalThreshold(goal, confirmed.amount) : null,
    finalThreshold,
    budgetLimit,
    budgetRemaining: base && budgetLimit !== null ? budgetLimit - base.amount : null,
  };
}

export interface SimulateGoalPaymentOptions {
  amount: number;
  /** Planned payment date; decides whether the payment falls in the usage period. */
  date: string;
  /** Today; decides whether a missing entry can still be made. */
  today: string;
}

export function simulateGoalPayment(
  goal: GoalShape & { id: string; name: string },
  amounts: AmountShape[],
  { amount, date, today }: SimulateGoalPaymentOptions,
): CardPaymentSimulationGoal {
  const progress = computeCardGoalProgress(goal, amounts, { referenceDate: today });
  const entry = resolveGoalEntryState(goal, today);
  const skipReason = resolveGoalPeriodPhase(goal, date) !== "active"
    ? "outside_period" as const
    : entry === "entry_expired" ? "entry_expired" as const : null;
  const baseAmount = progress.baseAmount ?? 0;
  const applicable = skipReason === null;
  const afterAmount = applicable ? baseAmount + amount : baseAmount;
  const noFurtherBenefit = goal.kind !== "budget" && progress.state === "complete";
  const step = goal.tierMode === "step" ? goal.stepAmount : null;
  const firstCount = step ? Math.floor(baseAmount / step) + 1 : 0;
  const lastCount = step ? Math.min(Math.floor(afterAmount / step), goal.stepMaxCount ?? Infinity) : 0;
  const reachedCount = applicable && !noFurtherBenefit && step ? Math.max(0, lastCount - firstCount + 1) : 0;
  const thresholds = step
    ? Array.from({ length: Math.min(reachedCount, 100) }, (_, i) => ({ threshold: (firstCount + i) * step, reward: stepReward(goal, firstCount + i) }))
    : listGoalThresholds(goal, afterAmount);
  const newlyReached = applicable && !noFurtherBenefit && goal.kind !== "budget"
    ? thresholds.filter((tier) => tier.threshold > baseAmount && tier.threshold <= afterAmount)
    : [];
  return {
    goalId: goal.id,
    goalName: goal.name,
    kind: goal.kind,
    applicable,
    skipReason,
    entry,
    baseAmount,
    baseUnrecorded: progress.baseAmount === null,
    afterAmount,
    newlyReached,
    newlyReachedStepRange: reachedCount > 0 && step ? {
      firstThreshold: firstCount * step, lastThreshold: lastCount * step, stepAmount: step,
      count: reachedCount, reward: goal.stepReward ?? "特典",
    } : null,
    nextThreshold: goal.kind === "budget" || noFurtherBenefit ? null : nextGoalThreshold(goal, afterAmount),
    noFurtherBenefit,
    budgetLimit: progress.budgetLimit,
    budgetRemainingAfter: progress.budgetLimit === null ? null : progress.budgetLimit - afterAmount,
    budgetExceededAfter: progress.budgetLimit !== null && afterAmount > progress.budgetLimit,
  };
}

export function summarizeMonthlyUsage(usages: CardMonthlyUsage[]): CardMonthlyUsageSummary {
  const provisional = usages.find((usage) => usage.status === "provisional") ?? null;
  const confirmed = usages.find((usage) => usage.status === "confirmed") ?? null;
  return { displayed: confirmed ?? provisional, provisional, confirmed };
}

export interface MonthlyReviewInputCard {
  id: string;
  name: string;
  goals: Array<GoalShape & { id: string; name: string; amounts: AmountShape[] }>;
  usages: CardMonthlyUsage[];
}

/** Month-end view: only amounts whose basis date is on or before the month end count. */
export function buildCardMonthlyReview(cards: MonthlyReviewInputCard[], yearMonth: string, today: string): CardMonthlyReviewCard[] {
  const monthStart = `${yearMonth}-01`;
  const monthEnd = getYearMonthEnd(yearMonth);
  const referenceDate = today < monthEnd ? today : monthEnd;
  return cards.map((card) => ({
    creditCardId: card.id,
    creditCardName: card.name,
    usage: summarizeMonthlyUsage(card.usages.filter((usage) => usage.yearMonth === yearMonth)),
    goals: card.goals
      .filter((goal) => goal.periodStart <= monthEnd && goal.periodEnd >= monthStart)
      .map((goal) => ({
        goalId: goal.id,
        goalName: goal.name,
        kind: goal.kind,
        periodStart: goal.periodStart,
        periodEnd: goal.periodEnd,
        progress: computeCardGoalProgress(goal, goal.amounts, { referenceDate, amountCutoff: monthEnd }),
      })),
  }));
}
