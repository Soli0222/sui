import { CARD_GOAL_STEP_MAX_COUNT_LIMIT, INT4_MAX, isValidYearMonth } from "@sui/shared";
import { z } from "zod";
import { isDateString } from "../lib/dates";
import { int32Schema, nonNegativeInt32Schema, positiveInt32Schema } from "../lib/validation";
import { name100Schema, uuidSchema } from "./fields";

export const cardGoalKindSchema = z.enum(["benefit", "campaign", "budget"]);
export const cardGoalTierModeSchema = z.enum(["fixed", "step"]);
export const cardGoalEntryStatusSchema = z.enum(["not_required", "unknown", "not_entered", "entered"]);
export const cardAmountStatusSchema = z.enum(["provisional", "confirmed"]);
export const calendarDateSchema = z.string().refine(isDateString, "YYYY-MM-DD の実在する日付を指定してください");
export const calendarYearMonthSchema = z.string().refine(isValidYearMonth, "YYYY-MM の実在する年月を指定してください");

function nullableText(max: number) {
  return z.string().max(max).nullable().optional().default(null)
    .transform((value) => (value === null ? null : value.trim() || null));
}

export const cardGoalTierSchema = z.object({
  threshold: positiveInt32Schema(),
  reward: z.string().trim().min(1).max(100),
}).strict();

export const cardGoalPayloadShape = {
  creditCardId: uuidSchema,
  kind: cardGoalKindSchema,
  name: name100Schema,
  periodStart: calendarDateSchema,
  periodEnd: calendarDateSchema,
  entryStatus: cardGoalEntryStatusSchema.optional().default("not_required"),
  entryDeadline: calendarDateSchema.nullable().optional().default(null),
  tierMode: cardGoalTierModeSchema.optional().default("fixed"),
  tiers: z.array(cardGoalTierSchema).max(20).optional().default([]),
  stepAmount: positiveInt32Schema().nullable().optional().default(null),
  stepMaxCount: z.number().int().min(1).max(CARD_GOAL_STEP_MAX_COUNT_LIMIT).nullable().optional().default(null),
  stepReward: nullableText(100),
  conditionNote: nullableText(500),
  sortOrder: int32Schema().optional().default(0),
};

export const cardGoalPayloadSchema = z.object(cardGoalPayloadShape).strict().superRefine((goal, ctx) => {
  if (goal.periodStart > goal.periodEnd) {
    ctx.addIssue({ code: "custom", path: ["periodEnd"], message: "利用期間の終了日は開始日以降にしてください" });
  }
  if (goal.tierMode === "fixed") {
    if (goal.tiers.length === 0) {
      ctx.addIssue({ code: "custom", path: ["tiers"], message: "閾値を1件以上指定してください" });
    }
    if (new Set(goal.tiers.map((tier) => tier.threshold)).size !== goal.tiers.length) {
      ctx.addIssue({ code: "custom", path: ["tiers"], message: "同じ目標の閾値は重複できません" });
    }
    if (goal.stepAmount !== null || goal.stepMaxCount !== null || goal.stepReward !== null) {
      ctx.addIssue({ code: "custom", path: ["stepAmount"], message: "固定の閾値では段階式の項目を指定できません" });
    }
  } else {
    if (goal.stepAmount === null) {
      ctx.addIssue({ code: "custom", path: ["stepAmount"], message: "段階式では刻みの金額が必要です" });
    }
    if (goal.tiers.length > 0) {
      ctx.addIssue({ code: "custom", path: ["tiers"], message: "段階式では閾値の一覧を指定できません" });
    }
    if (goal.stepAmount !== null && goal.stepMaxCount !== null && goal.stepAmount * goal.stepMaxCount > INT4_MAX) {
      ctx.addIssue({ code: "custom", path: ["stepMaxCount"], message: "最終閾値が上限を超えます" });
    }
  }
  if (goal.kind === "budget" && (goal.tierMode !== "fixed" || goal.tiers.length !== 1)) {
    ctx.addIssue({ code: "custom", path: ["tiers"], message: "予算は上限額を閾値1件で指定してください" });
  }
});

function confirmationRefinement(value: { status: "provisional" | "confirmed"; asOf: string; confirmedOn: string | null }, ctx: z.RefinementCtx) {
  if (value.status === "confirmed" && value.confirmedOn === null) {
    ctx.addIssue({ code: "custom", path: ["confirmedOn"], message: "確認済みの金額には確認日が必要です" });
  }
  if (value.status === "provisional" && value.confirmedOn !== null) {
    ctx.addIssue({ code: "custom", path: ["confirmedOn"], message: "暫定の金額には確認日を指定できません" });
  }
  if (value.confirmedOn !== null && value.confirmedOn < value.asOf) {
    ctx.addIssue({ code: "custom", path: ["confirmedOn"], message: "確認日は基準日以降にしてください" });
  }
}

export const cardGoalAmountPayloadShape = {
  status: cardAmountStatusSchema,
  amount: nonNegativeInt32Schema(),
  asOf: calendarDateSchema,
  confirmedOn: calendarDateSchema.nullable().optional().default(null),
  memo: nullableText(200),
};

export const cardGoalAmountPayloadSchema = z.object(cardGoalAmountPayloadShape).strict().superRefine(confirmationRefinement);

export const cardPaymentSimulationPayloadShape = {
  amount: positiveInt32Schema(),
  date: calendarDateSchema.optional(),
  creditCardIds: z.array(uuidSchema).optional(),
};

export const cardPaymentSimulationPayloadSchema = z.object(cardPaymentSimulationPayloadShape).strict();

export const cardMonthlyUsagePayloadShape = {
  amount: int32Schema(),
  asOf: calendarDateSchema,
  confirmedOn: calendarDateSchema.nullable().optional().default(null),
};

export function parseCardMonthlyUsagePayload(status: "provisional" | "confirmed", input: unknown) {
  return z.object(cardMonthlyUsagePayloadShape).strict()
    .superRefine((value, ctx) => confirmationRefinement({ ...value, status }, ctx))
    .parse(input);
}

export const monthQuerySchema = z.object({ month: calendarYearMonthSchema });
