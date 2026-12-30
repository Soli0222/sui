import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { addMonthsToYearMonth, type AccountsResponse, type BillingResponse, type DashboardResponse, type TransactionsResponse, type CardMonthlyReviewResponse } from "@sui/shared";
import type { SuiApiClient } from "../client";
import {
  booleanFlagSchema,
  buildMonthlyReportPrompt,
  toMonthDateRange,
  yearMonthSchema,
  serializePromptData,
} from "../helpers";

export function registerMonthlyReportPrompt(server: McpServer, apiClient: SuiApiClient) {
  server.prompt(
    "monthly-report",
    "指定月の収支レポートを生成する",
    {
      month: yearMonthSchema.describe("対象月（YYYY-MM）"),
      applyOffset: booleanFlagSchema.optional().describe("残高オフセットを適用するか"),
    },
    async ({ month, applyOffset = true }) => {
      const { startDate, endDate } = toMonthDateRange(month);
      const previousMonth = addMonthsToYearMonth(month, -1);
      const [dashboard, billing, accounts, transactions, cardReview] = await Promise.all([
        apiClient.get<DashboardResponse>(`/api/dashboard?applyOffset=${String(applyOffset)}`),
        apiClient.get<BillingResponse>(`/api/billings?month=${month}`),
        apiClient.get<AccountsResponse>("/api/accounts"),
        apiClient.get<TransactionsResponse>(
          `/api/transactions?page=1&limit=100&startDate=${startDate}&endDate=${endDate}`,
        ),
        apiClient.get<CardMonthlyReviewResponse>(`/api/card-goals/monthly-review?month=${previousMonth}`),
      ]);

      return {
        messages: [{
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              buildMonthlyReportPrompt(month, dashboard, billing, accounts, transactions),
              `【カード振り返り（前暦月 ${previousMonth}）】`,
              "月次利用額（利用日ベースの純額）と目標の月末累計は別の指標です。未反映は0円や請求額で補完しないでください。暫定額には基準日を付け、確認済みだけを公式達成とし、利用期間終了とエントリー期限切れを区別してください。",
              serializePromptData({ summary: JSON.stringify(cardReview) }),
            ].join("\n"),
          },
        }],
      };
    },
  );
}
