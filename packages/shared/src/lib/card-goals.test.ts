import { describe, expect, it } from "vitest";
import {
  buildCardMonthlyReview,
  computeCardGoalProgress,
  listGoalThresholds,
  selectLatestGoalAmount,
  simulateGoalPayment,
} from "./card-goals";
import type { CardGoal, CardGoalAmount, CardMonthlyUsage } from "../types/domain";

type Goal = Omit<CardGoal, "amounts" | "deletedAt" | "createdAt" | "updatedAt" | "creditCardId" | "conditionNote" | "sortOrder">;

const ana: Goal = {
  id: "goal-ana",
  name: "ANA 年間100万円",
  kind: "benefit",
  periodStart: "2026-12-16",
  periodEnd: "2027-12-15",
  entryStatus: "not_required",
  entryDeadline: null,
  tierMode: "fixed",
  tiers: [{ threshold: 1_000_000, reward: "ボーナスマイル" }],
  stepAmount: null,
  stepMaxCount: null,
  stepReward: null,
};

const stepCampaign: Goal = {
  ...ana,
  id: "goal-step",
  name: "20万円ごと",
  kind: "campaign",
  periodStart: "2027-01-01",
  periodEnd: "2027-03-31",
  tierMode: "step",
  tiers: [],
  stepAmount: 200_000,
  stepMaxCount: 3,
  stepReward: "1,000円分",
};

const budget: Goal = { ...ana, id: "goal-budget", name: "年間予算", kind: "budget", tiers: [{ threshold: 500_000, reward: "予算上限" }] };

let sequence = 0;
function amount(status: CardGoalAmount["status"], value: number, asOf: string, confirmedOn: string | null = null): CardGoalAmount {
  sequence += 1;
  return { id: `a${sequence}`, goalId: "g", status, amount: value, asOf, confirmedOn, memo: null, createdAt: `2027-01-01T00:00:${String(sequence).padStart(2, "0")}.000Z` };
}

const today = { referenceDate: "2027-06-01" };

describe("card goal amounts", () => {
  it("keeps int32 worst-case unlimited steps bounded and exact", () => {
    const goal = { ...stepCampaign, stepAmount: 1, stepMaxCount: null };
    const progress = computeCardGoalProgress(goal, [amount("provisional", 2147483647, "2027-01-31")], today);
    expect(progress.thresholds).toHaveLength(100);
    expect(progress.thresholdsComplete).toBe(false);
    expect(progress.nextThreshold?.threshold).toBe(2147483648);
    expect(progress.stepSummary?.projectedCount).toBe(2147483647);
    const simulation = simulateGoalPayment(goal, [amount("provisional", 2147483647, "2027-01-31")], { amount: 2147483647, date: "2027-02-01", today: "2027-02-01" });
    expect(simulation.newlyReached).toHaveLength(100);
    expect(simulation.newlyReachedStepRange).toMatchObject({ firstThreshold: 2147483648, lastThreshold: 4294967294, count: 2147483647 });
    expect(simulation.nextThreshold?.threshold).toBe(4294967295);
  });
  it("adopts the newest basis date and treats a later recording on the same date as a correction", () => {
    const records = [amount("provisional", 300_000, "2027-05-31"), amount("provisional", 100_000, "2027-04-30"), amount("provisional", 310_000, "2027-05-31")];
    expect(selectLatestGoalAmount(records, "provisional")).toEqual({ amount: 310_000, asOf: "2027-05-31", confirmedOn: null });
    expect(selectLatestGoalAmount(records, "provisional", "2027-05-30")).toMatchObject({ amount: 100_000 });
    expect(selectLatestGoalAmount(records, "confirmed")).toBeNull();
  });

  it("distinguishes an unrecorded goal from a recorded zero", () => {
    expect(computeCardGoalProgress(ana, [], today)).toMatchObject({ state: "unrecorded", baseAmount: null, nextThreshold: null });
    expect(computeCardGoalProgress(ana, [amount("provisional", 0, "2027-05-31")], today))
      .toMatchObject({ state: "in_progress", baseAmount: 0, nextThreshold: { threshold: 1_000_000, remaining: 1_000_000 } });
  });

  it("keeps a provisional crossing as projected until a confirmed amount reaches the threshold", () => {
    const provisional = [amount("provisional", 1_000_000, "2027-10-01")];
    expect(computeCardGoalProgress(ana, provisional, today)).toMatchObject({
      state: "final_projected",
      thresholds: [{ threshold: 1_000_000, state: "projected" }],
      nextThreshold: null,
      confirmedNextThreshold: null,
    });
    const confirmed = [...provisional, amount("confirmed", 1_000_000, "2027-10-01", "2027-10-20")];
    expect(computeCardGoalProgress(ana, confirmed, today)).toMatchObject({
      state: "complete",
      baseStatus: "confirmed",
      thresholds: [{ state: "achieved" }],
    });
  });

  it("uses a newer confirmed figure over an older, higher provisional figure", () => {
    const records = [amount("provisional", 1_050_000, "2027-10-01"), amount("confirmed", 980_000, "2027-10-15", "2027-10-16")];
    expect(computeCardGoalProgress(ana, records, today)).toMatchObject({
      baseAmount: 980_000,
      state: "in_progress",
      thresholds: [{ state: "pending" }],
      nextThreshold: { remaining: 20_000 },
    });
  });

  it("picks the next threshold strictly above the base and stops step goals at their cap", () => {
    expect(computeCardGoalProgress(stepCampaign, [amount("provisional", 200_000, "2027-01-31")], today))
      .toMatchObject({ nextThreshold: { threshold: 400_000, remaining: 200_000, reward: "1,000円分（2回目）" }, finalThreshold: 600_000 });
    expect(computeCardGoalProgress(stepCampaign, [amount("provisional", 650_000, "2027-03-31")], today))
      .toMatchObject({ state: "final_projected", nextThreshold: null });
    const unlimited = { ...stepCampaign, stepMaxCount: null };
    expect(computeCardGoalProgress(unlimited, [amount("confirmed", 650_000, "2027-03-31", "2027-04-10")], today))
      .toMatchObject({ state: "in_progress", finalThreshold: null, nextThreshold: { threshold: 800_000, remaining: 150_000 } });
    expect(listGoalThresholds(unlimited, 0)).toEqual([{ threshold: 200_000, reward: "1,000円分（1回目）" }]);
  });

  it("does not mark a goal missed only because its usage period ended", () => {
    const progress = computeCardGoalProgress(stepCampaign, [amount("provisional", 150_000, "2027-03-31")], { referenceDate: "2027-04-05" });
    expect(progress).toMatchObject({ phase: "ended", state: "in_progress", thresholds: [{ state: "pending" }, { state: "pending" }, { state: "pending" }] });
    expect(computeCardGoalProgress(stepCampaign, [], { referenceDate: "2026-12-31" }).phase).toBe("upcoming");
    expect(computeCardGoalProgress(stepCampaign, [], { referenceDate: "2027-03-31" }).phase).toBe("active");
  });

  it("separates entry states and never infers a missing entry from an unknown status", () => {
    const withEntry = (entryStatus: Goal["entryStatus"]) => ({ ...stepCampaign, entryStatus, entryDeadline: "2027-02-28" });
    expect(computeCardGoalProgress(withEntry("unknown"), [], { referenceDate: "2027-03-15" }).entry).toBe("unknown");
    expect(computeCardGoalProgress(withEntry("not_entered"), [], { referenceDate: "2027-02-28" }).entry).toBe("entry_required");
    expect(computeCardGoalProgress(withEntry("not_entered"), [], { referenceDate: "2027-03-01" }).entry).toBe("entry_expired");
    expect(computeCardGoalProgress(withEntry("entered"), [], { referenceDate: "2027-03-01" }).entry).toBe("entered");
  });

  it("reports budgets as within, over by provisional figure, or over by confirmed figure", () => {
    expect(computeCardGoalProgress(budget, [amount("provisional", 500_000, "2027-05-31")], today))
      .toMatchObject({ state: "within", budgetLimit: 500_000, budgetRemaining: 0, nextThreshold: null });
    expect(computeCardGoalProgress(budget, [amount("provisional", 520_000, "2027-05-31")], today))
      .toMatchObject({ state: "over_projected", budgetRemaining: -20_000 });
    expect(computeCardGoalProgress(budget, [amount("confirmed", 520_000, "2027-05-31", "2027-06-01")], today))
      .toMatchObject({ state: "over" });
  });
});

describe("card payment simulation", () => {
  const options = { amount: 250_000, date: "2027-02-10", today: "2027-02-01" };

  it("lists the thresholds a payment would newly reach and the remaining amount after it", () => {
    expect(simulateGoalPayment(stepCampaign, [amount("provisional", 180_000, "2027-01-31")], options)).toMatchObject({
      applicable: true,
      baseAmount: 180_000,
      afterAmount: 430_000,
      newlyReached: [{ threshold: 200_000 }, { threshold: 400_000 }],
      nextThreshold: { threshold: 600_000, remaining: 170_000 },
      noFurtherBenefit: false,
    });
  });

  it("counts from zero for an unrecorded goal and flags it", () => {
    expect(simulateGoalPayment(stepCampaign, [], options)).toMatchObject({ baseUnrecorded: true, baseAmount: 0, afterAmount: 250_000 });
  });

  it("skips goals outside the usage period or past the entry deadline", () => {
    expect(simulateGoalPayment(stepCampaign, [], { ...options, date: "2027-04-01" }))
      .toMatchObject({ applicable: false, skipReason: "outside_period", afterAmount: 0, newlyReached: [] });
    const expired = { ...stepCampaign, entryStatus: "not_entered" as const, entryDeadline: "2027-01-31" };
    expect(simulateGoalPayment(expired, [], options)).toMatchObject({ applicable: false, skipReason: "entry_expired" });
    const pendingEntry = { ...expired, entryDeadline: "2027-02-28" };
    expect(simulateGoalPayment(pendingEntry, [], options)).toMatchObject({ applicable: true, entry: "entry_required" });
  });

  it("shows no further benefit once the final threshold is confirmed", () => {
    const records = [amount("confirmed", 1_000_000, "2027-01-31", "2027-02-01")];
    expect(simulateGoalPayment({ ...ana }, records, options)).toMatchObject({ noFurtherBenefit: true, newlyReached: [], nextThreshold: null });
  });

  it("flags a budget that the payment would exceed", () => {
    expect(simulateGoalPayment(budget, [amount("provisional", 300_000, "2027-01-31")], options))
      .toMatchObject({ budgetLimit: 500_000, budgetRemainingAfter: -50_000, budgetExceededAfter: true, newlyReached: [] });
  });
});

describe("card monthly review", () => {
  function usage(status: CardMonthlyUsage["status"], value: number, yearMonth = "2026-12"): CardMonthlyUsage {
    return { id: `${status}-${yearMonth}`, creditCardId: "card", yearMonth, status, amount: value, asOf: `${yearMonth}-28`, confirmedOn: null, createdAt: "", updatedAt: "" };
  }

  it("uses only month-end amounts and prefers a confirmed monthly usage", () => {
    const records = [
      amount("provisional", 50_000, "2026-12-31"),
      amount("confirmed", 48_000, "2026-12-31", "2027-01-05"),
      amount("provisional", 120_000, "2027-01-15"),
    ];
    const [card] = buildCardMonthlyReview([{
      id: "card",
      name: "ANA",
      goals: [{ ...ana, amounts: records }, { ...stepCampaign, amounts: [] }],
      usages: [usage("provisional", 52_000), usage("confirmed", 51_000), usage("provisional", 9_000, "2027-01")],
    }], "2026-12", "2027-02-01");
    expect(card.usage.displayed).toMatchObject({ status: "confirmed", amount: 51_000 });
    expect(card.usage.provisional).toMatchObject({ amount: 52_000 });
    expect(card.goals).toHaveLength(1);
    expect(card.goals[0].progress).toMatchObject({ amountCutoff: "2026-12-31", baseAmount: 48_000, baseStatus: "confirmed", referenceDate: "2026-12-31" });
  });

  it("shows a card without usage or goals as unrecorded", () => {
    const [card] = buildCardMonthlyReview([{ id: "card", name: "JAL", goals: [], usages: [] }], "2027-01", "2027-01-10");
    expect(card.usage).toEqual({ displayed: null, provisional: null, confirmed: null });
    expect(card.goals).toEqual([]);
  });
});
