import { or } from "@sui/db";
import type { TransactionClient } from "@sui/db";
import { BadRequestError } from "../lib/http";
import { normalizeCurrencyCode } from "../lib/currency";

export async function assertRecurringTransferCurrency(tx: TransactionClient, accountId: string, currencyCode: string) {
  const transfers = await tx.orm.public.RecurringItem.where({ deletedAt: null, type: "transfer" })
    .where(row => or(row.accountId.eq(accountId), row.transferToAccountId.eq(accountId)))
    .include("account")
    .include("transferToAccount")
    .all();
  for (const transfer of transfers) {
    const other = transfer.accountId === accountId ? transfer.transferToAccount : transfer.account;
    if (other && normalizeCurrencyCode(other.currencyCode) !== currencyCode) {
      throw new BadRequestError("Currency change would invalidate a recurring transfer; update or remove the transfer first");
    }
  }
}
