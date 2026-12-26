import { prisma } from "../lib/db";
import { normalizeCurrencyCode, toJpy } from "../lib/currency";

export const MAX_HISTORY_POINTS = 2048;

// Aggregate inside PostgreSQL: neither a busy day nor an all-time query loads
// individual ledger records into the Node process. Bucket endpoints remain exact.
export async function getBalanceHistory(accountId: string | undefined, startDate: string | undefined, endDate: string, applyOffset: boolean) {
  return prisma.transaction(async (tx) => {
    const accounts = await tx.orm.public.Account.where({
      deletedAt: null,
      ...(accountId ? { id: accountId } : {}),
    })
      .select("id", "balance", "balanceOffset", "currencyCode", "exchangeRateToJpy")
      .all();
    const account = accountId ? accounts[0] : undefined;
    if (accountId && !account) return null;
    let balance = accounts.reduce((sum, item) => {
      const value = item.balance - (applyOffset ? item.balanceOffset : 0);
      return sum + (accountId ? value : toJpy(value, item));
    }, 0);
    const scope = accountId ?? "";
    const start = startDate ?? "";
    const rows = await tx.query(tx.raw.sql`
      WITH scoped AS (
        SELECT t.id, t.date, t.created_at, t.description, CASE WHEN ${scope}::text = '' AND upper(coalesce(a.currency_code, d.currency_code, 'JPY')) IN ('USD', 'EUR')
          THEN floor((t.amount::double precision / 100) * coalesce(a.exchange_rate_to_jpy, d.exchange_rate_to_jpy, 1) + 0.5)
          ELSE t.amount::double precision END *
        CASE WHEN t.type IN ('income', 'adjustment') THEN 1 WHEN t.type = 'expense' THEN -1
          WHEN ${scope}::text <> '' THEN CASE WHEN t.account_id = nullif(${scope}, '')::uuid THEN -1 ELSE 1 END
          WHEN t.account_id IS NULL THEN 1 WHEN t.transfer_to_account_id IS NULL THEN -1 ELSE 0 END AS delta
        FROM transactions t
        LEFT JOIN accounts a ON a.id = t.account_id
        LEFT JOIN accounts d ON d.id = t.transfer_to_account_id
        WHERE t.deleted_at IS NULL
          AND (${scope}::text = '' OR t.account_id = nullif(${scope}, '')::uuid OR t.transfer_to_account_id = nullif(${scope}, '')::uuid)
          AND (${start}::text = '' OR t.date >= nullif(${start}, '')::date)
      ), bounds AS (
        SELECT min(date) FILTER (WHERE date <= ${endDate}::date) AS first_date,
          greatest(1, ceil(((${endDate}::date - min(date) FILTER (WHERE date <= ${endDate}::date)) + 1)::numeric / ${MAX_HISTORY_POINTS}))::int AS days
        FROM scoped
      ), bucketed AS (
        SELECT s.*, b.days, CASE WHEN s.date > ${endDate}::date THEN -1
          ELSE (s.date - b.first_date) / b.days END AS bucket
        FROM scoped s CROSS JOIN bounds b
      ), totals AS (
        SELECT bucket, days, max(date) AS date, sum(delta)::double precision AS delta, count(*) AS count
        FROM bucketed GROUP BY bucket, days
      ), descriptions AS (
        SELECT DISTINCT ON (bucket) bucket, description FROM bucketed ORDER BY bucket, date, created_at, id
      )
      SELECT t.*, d.description FROM totals t JOIN descriptions d USING (bucket)
      ORDER BY (t.bucket = -1) DESC, t.bucket DESC
    `.returnsRow({
      bucket: "pg/int4@1", days: "pg/int4@1", date: "pg/date-string@1",
      delta: "pg/float8@1", count: "pg/int8@1", description: "pg/text@1",
    }).build()).toArray();
    const currencyCode = account ? normalizeCurrencyCode(account.currencyCode) : "JPY";
    const points = [];
    let bucketDays = 1;
    for (const row of rows) {
      if (row.bucket !== -1) {
        bucketDays = row.days;
        points.push({
          date: row.date, balance,
          balanceJpy: account ? toJpy(balance, account) : balance, currencyCode,
          description: `${row.description}${row.count > 1n ? ` 他${row.count - 1n}件` : ""}${row.days > 1 ? `（${row.days}日単位の期末残高）` : ""}`,
        });
      }
      balance -= row.delta;
    }
    return { points: points.reverse(), bucketDays };
  }, { isolationLevel: "RepeatableRead" });
}
