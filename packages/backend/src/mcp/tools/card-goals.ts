import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CardGoalWithProgress, CardMonthlyReviewResponse, CardMonthlyUsage, CardMonthlyUsageSaveResponse, CardPaymentSimulationResponse } from "@sui/shared";
import { z } from "zod";
import { cardAmountStatusSchema, calendarYearMonthSchema, cardGoalAmountPayloadShape, cardGoalPayloadShape, cardMonthlyUsagePayloadShape, cardPaymentSimulationPayloadShape } from "../../schemas/card-goals";
import type { SuiApiClient } from "../client";
import { confirmDeleteSchema, createToolAnnotations, deletePreview, deleteToolAnnotations, moneySchema, nonNegativeMoneySchema, positiveMoneySchema, readOnlyToolAnnotations, registerTool, textContent, updateToolAnnotations, uuidSchema } from "../helpers";

const id = uuidSchema.describe("取得元: list_card_goals.items[].id / get_card_goal.item.id");
const creditCardId = uuidSchema.describe("取得元: list_credit_cards.items[].id");
const month = calendarYearMonthSchema.describe("利用者が指定する利用月（YYYY-MM、暦月・利用日基準）");
const goalShape = {
  ...cardGoalPayloadShape, creditCardId,
  tiers: z.array(z.object({ threshold: positiveMoneySchema, reward: z.string().trim().min(1).max(100) })).max(20).optional().default([]),
  stepAmount: positiveMoneySchema.nullable().optional().default(null),
  sortOrder: moneySchema.optional().default(0),
};
const currency = { currencyCode: "JPY" as const };

export function registerCardGoalTools(server: McpServer, api: SuiApiClient) {
  registerTool(server, "list_card_goals", "カード目標と進捗を一覧する。暫定と確認済みは合算しない",
    { creditCardId: creditCardId.optional() }, readOnlyToolAnnotations, async ({ creditCardId }) => {
      const items = await api.get<CardGoalWithProgress[]>(`/api/card-goals${creditCardId ? `?creditCardId=${creditCardId}` : ""}`);
      return textContent(`${items.length} 件のカード目標`, { items, complete: true, ...currency });
    });
  registerTool(server, "get_card_goal", "カード目標の現行設定・記録・進捗を取得する",
    { id }, readOnlyToolAnnotations, async ({ id }) =>
      textContent("カード目標", { item: await api.get<CardGoalWithProgress>(`/api/card-goals/${id}`), ...currency }));
  registerTool(server, "create_card_goal", "カード目標を作成する。請求・残高予測には反映しない",
    goalShape, createToolAnnotations, async args =>
      textContent("カード目標を作成しました", { item: await api.post<CardGoalWithProgress>("/api/card-goals", args), ...currency }));
  registerTool(server, "update_card_goal", "カード目標を全項目更新する。get_card_goal で取得した現行値を保持し、閾値一覧は差し替える",
    { id, ...goalShape }, updateToolAnnotations, async ({ id, ...payload }) =>
      textContent("カード目標を更新しました", { item: await api.put<CardGoalWithProgress>(`/api/card-goals/${id}`, payload), ...currency }));
  registerTool(server, "delete_card_goal", "カード目標を削除する。confirm: true のみ実行",
    { id, confirm: confirmDeleteSchema }, deleteToolAnnotations, async ({ id, confirm }) => {
      if (confirm !== true) {
        const item = await api.get<CardGoalWithProgress>(`/api/card-goals/${id}`);
        return deletePreview("カード目標", id, `${item.creditCardName} / ${item.name}`, currency);
      }
      await api.delete(`/api/card-goals/${id}`);
      return textContent("カード目標を削除しました", { id, deleted: true, executed: true, ...currency });
    });
  registerTool(server, "add_card_goal_amount", "調整済みの累計算入額を追記する。差額ではない。sui は控除し直さない。確認済みには本人の公式確認と確認日が必要",
    { id, ...cardGoalAmountPayloadShape, amount: nonNegativeMoneySchema }, createToolAnnotations, async ({ id, ...payload }) =>
      textContent("累計算入額を追記しました", { item: await api.post<CardGoalWithProgress>(`/api/card-goals/${id}/amounts`, payload), ...currency }));
  registerTool(server, "delete_card_goal_amount", "誤入力の累計算入額を削除する。confirm: true のみ実行",
    { id, amountId: uuidSchema.describe("取得元: get_card_goal.item.amounts[].id"), confirm: confirmDeleteSchema },
    deleteToolAnnotations, async ({ id, amountId, confirm }) => {
      if (confirm !== true) {
        const goal = await api.get<CardGoalWithProgress>(`/api/card-goals/${id}`);
        const item = goal.amounts.find(a => a.id === amountId);
        return deletePreview("累計算入額", amountId, item ? `${goal.name} / ${item.asOf} / ${item.amount} 円 / ${item.status}` : null, currency);
      }
      await api.delete(`/api/card-goals/${id}/amounts/${amountId}`);
      return textContent("累計算入額を削除しました", { id: amountId, deleted: true, executed: true, ...currency });
    });
  registerTool(server, "simulate_card_payment", "予定の支払いが各目標の対象になると仮定した試算。保存しない。特典のためだけの購入を勧めない",
    { ...cardPaymentSimulationPayloadShape, amount: positiveMoneySchema, creditCardIds: z.array(creditCardId).optional().describe("取得元: list_credit_cards.items[].id") },
    readOnlyToolAnnotations, async args =>
      textContent("対象になると仮定した決済比較", { ...await api.post<CardPaymentSimulationResponse>("/api/card-goals/simulate", args), ...currency }));
  registerTool(server, "get_card_monthly_review", "選択月の月次利用額と月末基準の目標進捗を別々に取得する。未反映は0ではなく、請求額で補完しない",
    { month }, readOnlyToolAnnotations, async ({ month }) =>
      textContent(`${month} のカード振り返り`, { ...await api.get<CardMonthlyReviewResponse>(`/api/card-goals/monthly-review?month=${month}`), ...currency }));
  registerTool(server, "list_card_monthly_usages", "暦月・利用日ベースのカード決済純額を一覧する。返金取消は一度だけ反映、銀行引落・キャンペーン固有の除外は含めない",
    { month }, readOnlyToolAnnotations, async ({ month }) =>
      textContent(`${month} の月次利用額`, { items: await api.get<CardMonthlyUsage[]>(`/api/credit-cards/monthly-usages?month=${month}`), complete: true, ...currency }));
  registerTool(server, "save_card_monthly_usage", "調整済みの月次利用額を最新値保存する。古い基準日は applied:false。確認済みは同じ暦月・利用日基準・範囲の公式値のみ。請求月の額は不可",
    { creditCardId, yearMonth: month, status: cardAmountStatusSchema, ...cardMonthlyUsagePayloadShape, amount: moneySchema },
    updateToolAnnotations, async ({ creditCardId, yearMonth, status, ...payload }) =>
      textContent("月次利用額の保存結果", { ...await api.put<CardMonthlyUsageSaveResponse>(`/api/credit-cards/${creditCardId}/monthly-usages/${yearMonth}/${status}`, payload), ...currency }));
  registerTool(server, "delete_card_monthly_usage", "月次利用額を削除する。confirm: true のみ実行",
    { creditCardId, yearMonth: month, status: cardAmountStatusSchema, confirm: confirmDeleteSchema },
    deleteToolAnnotations, async ({ creditCardId, yearMonth, status, confirm }) => {
      const key = `${creditCardId}:${yearMonth}:${status}`;
      if (confirm !== true) {
        const items = await api.get<CardMonthlyUsage[]>(`/api/credit-cards/monthly-usages?month=${yearMonth}`);
        const item = items.find(a => a.creditCardId === creditCardId && a.status === status);
        return deletePreview("月次利用額", key, item ? `${yearMonth} / ${status} / ${item.amount} 円` : null, currency);
      }
      await api.delete(`/api/credit-cards/${creditCardId}/monthly-usages/${yearMonth}/${status}`);
      return textContent("月次利用額を削除しました", { id: key, deleted: true, executed: true, ...currency });
    });
}
