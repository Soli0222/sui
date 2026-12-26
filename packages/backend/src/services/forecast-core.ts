import type { AccountForecast, DashboardResponse, ForecastEvent, ForecastEventSource } from "@sui/shared";
import type {
  Account,
  CreditCard,
  CreditCardAssumption,
  CreditCardBilling,
  CreditCardItem,
  Loan,
  RecurringItem,
  RecurringItemAmountChange,
  RecurringItemType,
  Transaction,
} from "@sui/db";
import {
  DEFAULT_CURRENCY_CODE,
  DEFAULT_EXCHANGE_RATE_TO_JPY,
  DEFAULT_SETTINGS,
  resolveDatedAmount,
  type SupportedCurrencyCode,
} from "@sui/shared";
import {
  addMonthsToYearMonth,
  getCurrentYearMonth,
  resolveDateFromYearMonth,
} from "../lib/dates";
import { getOccurrenceDatesInMonth, isOneTimeSchedule } from "@sui/shared";
import { adjustToBusinessDay } from "../lib/business-day";
import { normalizeCurrencyCode, toJpy } from "../lib/currency";
import { resolveBillingAmount, resolveCreditCardClosingDate } from "./billings";
import { buildLoanForecastEvents, buildLoanTransactionSummaries } from "./loans";

export interface RawForecastEvent {
  id: string;
  date: string;
  baseYearMonth?: string;
  type: "income" | "expense" | "transfer";
  source: ForecastEventSource;
  isAssumption: boolean;
  description: string;
  amount: number;
  currencyCode?: SupportedCurrencyCode;
  exchangeRateToJpy?: number;
  accountId: string | null;
  transferToAccountId?: string | null;
  sourcePriority: number;
  sortOrder: number;
}

type CurrencyAccount = {
  id: string;
  currencyCode: string;
  exchangeRateToJpy: number;
};

export type ForecastRecurringItem = RecurringItem & {
  account: CurrencyAccount | null;
  transferToAccount: CurrencyAccount | null;
  amountChanges?: RecurringItemAmountChange[];
};

export type ForecastCreditCard = CreditCard & {
  account: CurrencyAccount | null;
  assumptions: CreditCardAssumption[];
};

export type ForecastBilling = CreditCardBilling & {
  items: CreditCardItem[];
};

export type ForecastLoan = Loan & {
  account: CurrencyAccount | null;
};

export interface BuildDashboardCoreInput {
  accounts: Account[];
  recurringItems: ForecastRecurringItem[];
  creditCards: ForecastCreditCard[];
  billings: ForecastBilling[];
  loans: ForecastLoan[];
  confirmedTransactions: Array<Pick<Transaction, "forecastEventId" | "amount">>;
  today: string;
  forecastMonths: number;
  applyOffset: boolean;
}

function createRecurringId(id: string, identifier: string) {
  return `recurring:${id}:${identifier}`;
}

function createCreditCardCardId(cardId: string, yearMonth: string) {
  return `credit-card:${cardId}:${yearMonth}`;
}

const eventTypeOrder: Record<RawForecastEvent["type"], number> = {
  income: 0,
  transfer: 1,
  expense: 2,
};

export function sortEvents(events: RawForecastEvent[]) {
  return events.sort((left, right) => {
    if (left.date !== right.date) {
      return left.date.localeCompare(right.date);
    }

    if (left.type !== right.type) {
      return eventTypeOrder[left.type] - eventTypeOrder[right.type];
    }

    if (left.sourcePriority !== right.sourcePriority) {
      return left.sourcePriority - right.sourcePriority;
    }

    if (left.sortOrder !== right.sortOrder) {
      return left.sortOrder - right.sortOrder;
    }

    return left.description.localeCompare(right.description);
  });
}

export function applyEvent(
  balance: number,
  event: Pick<RawForecastEvent, "type" | "amount" | "accountId" | "transferToAccountId">,
) {
  if (event.type === "income") {
    return balance + event.amount;
  }

  if (event.type === "expense") {
    return balance - event.amount;
  }

  const hasSource = event.accountId != null;
  const hasDestination = event.transferToAccountId != null;

  if (hasSource && hasDestination) {
    return balance;
  }

  if (hasSource) {
    return balance - event.amount;
  }

  if (hasDestination) {
    return balance + event.amount;
  }

  return balance;
}

function getEventAmountJpy(event: Pick<RawForecastEvent, "amount" | "currencyCode" | "exchangeRateToJpy">) {
  return toJpy(event.amount, {
    currencyCode: event.currencyCode ?? DEFAULT_CURRENCY_CODE,
    exchangeRateToJpy: event.exchangeRateToJpy ?? DEFAULT_EXCHANGE_RATE_TO_JPY,
  });
}

function getAccountCurrency(account: CurrencyAccount | null | undefined) {
  return {
    currencyCode: account ? normalizeCurrencyCode(account.currencyCode) : DEFAULT_CURRENCY_CODE,
    exchangeRateToJpy: account?.exchangeRateToJpy ?? DEFAULT_EXCHANGE_RATE_TO_JPY,
  };
}

function getDisposableBalance(account: { balance: number; balanceOffset: number }) {
  return account.balance - account.balanceOffset;
}

function getEffectiveBalance(
  account: { balance: number; balanceOffset: number },
  applyOffset: boolean,
) {
  return applyOffset ? getDisposableBalance(account) : account.balance;
}

export function buildDashboardCore({
  accounts,
  recurringItems,
  creditCards,
  billings,
  loans,
  confirmedTransactions,
  today,
  forecastMonths,
  applyOffset,
}: BuildDashboardCoreInput): DashboardResponse {
  const currentYearMonth = getCurrentYearMonth(today);
  const defaultSettlementDay = Number(DEFAULT_SETTINGS.credit_card_settlement_day);

  const billingMap = new Map(
    billings.map((billing) => [
      billing.yearMonth,
      {
        ...billing,
        itemMap: new Map(billing.items.map((item) => [item.creditCardId, item])),
      },
    ]),
  );
  const confirmedEventIds = new Set(
    confirmedTransactions
      .map((transaction) => transaction.forecastEventId)
      .filter((value): value is string => Boolean(value)),
  );

  const rawEvents: RawForecastEvent[] = [];
  const generatedEventIds = new Set<string>();

  const displayStartYearMonth = currentYearMonth;
  const displayEndYearMonth = addMonthsToYearMonth(currentYearMonth, forecastMonths - 1);
  const candidateStartYearMonth = addMonthsToYearMonth(displayStartYearMonth, -1);
  const candidateEndYearMonth = addMonthsToYearMonth(displayEndYearMonth, 1);

  function isWithinDisplayRange(yearMonth: string) {
    return yearMonth >= displayStartYearMonth && yearMonth <= displayEndYearMonth;
  }

  function addEvent(event: RawForecastEvent) {
    if (generatedEventIds.has(event.id)) {
      return;
    }
    generatedEventIds.add(event.id);
    rawEvents.push(event);
  }

  for (
    let candidateYearMonth = candidateStartYearMonth;
    candidateYearMonth <= candidateEndYearMonth;
    candidateYearMonth = addMonthsToYearMonth(candidateYearMonth, 1)
  ) {
    for (const item of recurringItems) {
      if (item.type === "transfer" && item.account && item.transferToAccount &&
          normalizeCurrencyCode(item.account.currencyCode) !== normalizeCurrencyCode(item.transferToAccount.currencyCode)) {
        continue;
      }
      const startDate = item.startDate;
      const endDate = item.endDate;
      const startYearMonth = startDate?.slice(0, 7) ?? null;
      const endYearMonth = endDate?.slice(0, 7) ?? null;

      if (
        startYearMonth &&
        candidateYearMonth < addMonthsToYearMonth(startYearMonth, -1)
      ) {
        continue;
      }

      if (
        endYearMonth &&
        candidateYearMonth > addMonthsToYearMonth(endYearMonth, 1)
      ) {
        continue;
      }

      const schedule = {
        recurrence: item.recurrence,
        interval: item.interval,
        dayOfMonth: item.dayOfMonth,
        dayOfWeek: item.dayOfWeek,
        startDate,
        endDate,
      };
      const isOneTime = isOneTimeSchedule(schedule);

      const pushEvent = (baseDate: string, baseYearMonth: string, identifier: string) => {
        const date = adjustToBusinessDay(baseDate, item.dateShiftPolicy);
        if (!isOneTime) {
          if (startDate && date < startDate) {
            return;
          }

          if (endDate && date > endDate) {
            return;
          }
        }

        const dateYearMonth = date.slice(0, 7);
        if (!isWithinDisplayRange(baseYearMonth) && !isWithinDisplayRange(dateYearMonth)) {
          return;
        }

        addEvent({
          id: createRecurringId(item.id, identifier),
          date,
          baseYearMonth,
          type: item.type as RecurringItemType,
          source: item.type === "transfer" ? "transfer" : "recurring",
          isAssumption: false,
          description: item.name,
          amount: resolveDatedAmount(item.amount, (item.amountChanges ?? []).map((change) => ({ effectiveFrom: change.effectiveFrom, amount: change.amount })), baseDate),
          ...getAccountCurrency(item.account ?? item.transferToAccount),
          accountId: item.accountId,
          transferToAccountId: item.transferToAccountId,
          sourcePriority: 10,
          sortOrder: item.sortOrder,
        });
      };

      for (const baseDate of getOccurrenceDatesInMonth(schedule, candidateYearMonth, isOneTime)) {
        const identifier = item.recurrence === "weekly" ? baseDate : candidateYearMonth;
        pushEvent(baseDate, candidateYearMonth, identifier);
      }
    }
  }

  for (let offset = -1; offset <= forecastMonths; offset += 1) {
    const yearMonth = addMonthsToYearMonth(currentYearMonth, offset);

    const billing = billingMap.get(yearMonth);
    for (const card of creditCards) {
      const billingItem = billing?.itemMap.get(card.id);
      const closingDate = resolveCreditCardClosingDate({
        yearMonth,
        closingDay: card.closingDay,
        settlementDay: card.settlementDay,
      });
      const resolvedBilling = resolveBillingAmount({
        actualAmount: billingItem?.amount ?? null,
        assumptions: card.assumptions,
        yearMonth,
        monthOffset: offset,
        ...(closingDate ? { useSafetyValve: today <= closingDate } : {}),
      });
      const amount = resolvedBilling.amount;
      const date = billing?.settlementDate
        ? billing.settlementDate
        : adjustToBusinessDay(
            resolveDateFromYearMonth(yearMonth, card.settlementDay ?? defaultSettlementDay),
            card.dateShiftPolicy,
          );

      if (amount <= 0) {
        continue;
      }

      const dateYearMonth = date.slice(0, 7);
      if (!isWithinDisplayRange(yearMonth) && !isWithinDisplayRange(dateYearMonth)) {
        continue;
      }

      addEvent({
        id: createCreditCardCardId(card.id, yearMonth),
        date,
        baseYearMonth: yearMonth,
        type: "expense",
        source: "credit-card",
        isAssumption: resolvedBilling.sourceType !== "actual",
        description: resolvedBilling.sourceType === "actual"
          ? `${card.name} 引き落とし (${yearMonth})`
          : `${card.name} 仮定値 (${yearMonth})`,
        amount,
        ...getAccountCurrency(card.account),
        accountId: card.accountId,
        sourcePriority: 20,
        sortOrder: card.sortOrder,
      });
    }
  }

  const loanSummaries = buildLoanTransactionSummaries(confirmedTransactions);
  for (const loan of loans) {
    for (const event of buildLoanForecastEvents(loan, loanSummaries.get(loan.id), today, forecastMonths)) {
      const loanMatch = /^loan:([^:]+):(\d{4}-\d{2})$/.exec(event.id);
      const baseYearMonth = loanMatch ? loanMatch[2] : event.date.slice(0, 7);
      const dateYearMonth = event.date.slice(0, 7);
      if (!isWithinDisplayRange(baseYearMonth) && !isWithinDisplayRange(dateYearMonth)) {
        continue;
      }

      addEvent({
        id: event.id,
        date: event.date,
        baseYearMonth,
        type: "expense",
        source: "loan",
        isAssumption: false,
        description: event.description,
        amount: event.amount,
        ...getAccountCurrency(loan.account),
        accountId: loan.accountId,
        sourcePriority: 30,
        sortOrder: 0,
      });
    }
  }

  const sortedEvents = sortEvents(rawEvents).filter((event) => !confirmedEventIds.has(event.id));

  const totalBalance = accounts.reduce(
    (sum, account) => sum + toJpy(getEffectiveBalance(account, applyOffset), account),
    0,
  );
  const pastEvents = sortedEvents.filter((event) => event.date < today);
  const overdueForecast: ForecastEvent[] = [];
  let runningOverdueBalance = totalBalance;

  for (const event of pastEvents) {
    const amountJpy = getEventAmountJpy(event);
    const currencyCode = event.currencyCode ?? DEFAULT_CURRENCY_CODE;
    runningOverdueBalance = applyEvent(runningOverdueBalance, {
      type: event.type,
      amount: amountJpy,
      accountId: event.accountId,
      transferToAccountId: event.transferToAccountId,
    });
    overdueForecast.push({
      id: event.id,
      date: event.date,
      type: event.type,
      source: event.source,
      isAssumption: event.isAssumption,
      description: event.description,
      amount: event.amount,
      amountJpy,
      balance: runningOverdueBalance,
      balanceJpy: runningOverdueBalance,
      currencyCode,
      accountId: event.accountId,
      transferToAccountId: event.transferToAccountId,
    });
  }

  const futureEvents = sortedEvents.filter((event) => event.date >= today);

  const forecast: ForecastEvent[] = [];
  let runningTotalBalance = totalBalance;
  let minBalance = totalBalance;

  const accountStates = new Map(
    accounts.map((account) => [
      account.id,
      {
        accountId: account.id,
        accountName: account.name,
        currencyCode: normalizeCurrencyCode(account.currencyCode),
        exchangeRateToJpy: account.exchangeRateToJpy,
        currentBalance: getEffectiveBalance(account, applyOffset),
        currentBalanceJpy: toJpy(getEffectiveBalance(account, applyOffset), account),
        runningBalance: getEffectiveBalance(account, applyOffset),
        runningRealBalance: account.balance,
        events: [] as ForecastEvent[],
        minBalance: getEffectiveBalance(account, applyOffset),
        minBalanceJpy: toJpy(getEffectiveBalance(account, applyOffset), account),
        minBalanceDate: today,
        willBeRealNegative: account.balance < 0,
        firstRealNegativeDate: account.balance < 0 ? today : null as string | null,
      },
    ]),
  );

  const appendAccountEvent = (
    accountId: string | null | undefined,
    event: RawForecastEvent,
    balanceDelta: number,
    amountJpy: number,
    currencyCode: SupportedCurrencyCode,
  ) => {
    if (!accountId) {
      return;
    }

    const accountState = accountStates.get(accountId);
    if (!accountState) {
      return;
    }

    accountState.runningBalance += balanceDelta;
    accountState.runningRealBalance += balanceDelta;
    if (accountState.runningRealBalance < 0) {
      accountState.willBeRealNegative = true;
      accountState.firstRealNegativeDate ??= event.date;
    }
    if (accountState.runningBalance < accountState.minBalance) {
      accountState.minBalance = accountState.runningBalance;
      accountState.minBalanceJpy = toJpy(accountState.runningBalance, accountState);
      accountState.minBalanceDate = event.date;
    }

    accountState.events.push({
      id: event.id,
      date: event.date,
      type: event.type,
      source: event.source,
      isAssumption: event.isAssumption,
      description: event.description,
      amount: event.amount,
      amountJpy,
      balance: accountState.runningBalance,
      balanceJpy: toJpy(accountState.runningBalance, accountState),
      currencyCode,
      accountId: event.accountId,
      transferToAccountId: event.transferToAccountId,
    });
  };

  for (const event of futureEvents) {
    const amountJpy = getEventAmountJpy(event);
    const currencyCode = event.currencyCode ?? DEFAULT_CURRENCY_CODE;
    runningTotalBalance = applyEvent(runningTotalBalance, {
      type: event.type,
      amount: amountJpy,
      accountId: event.accountId,
      transferToAccountId: event.transferToAccountId,
    });
    minBalance = Math.min(minBalance, runningTotalBalance);

    forecast.push({
      id: event.id,
      date: event.date,
      type: event.type,
      source: event.source,
      isAssumption: event.isAssumption,
      description: event.description,
      amount: event.amount,
      amountJpy,
      balance: runningTotalBalance,
      balanceJpy: runningTotalBalance,
      currencyCode,
      accountId: event.accountId,
      transferToAccountId: event.transferToAccountId,
    });

    if (event.type === "transfer") {
      appendAccountEvent(event.accountId, event, -event.amount, amountJpy, currencyCode);
      appendAccountEvent(event.transferToAccountId, event, event.amount, amountJpy, currencyCode);
      continue;
    }

    appendAccountEvent(
      event.accountId,
      event,
      event.type === "income" ? event.amount : -event.amount,
      amountJpy,
      currencyCode,
    );
  }

  const accountForecasts: AccountForecast[] = Array.from(accountStates.values()).map((state) => ({
    accountId: state.accountId,
    accountName: state.accountName,
    currentBalance: state.currentBalance,
    currentBalanceJpy: state.currentBalanceJpy,
    currencyCode: state.currencyCode,
    exchangeRateToJpy: state.exchangeRateToJpy,
    events: state.events,
    minBalance: state.minBalance,
    minBalanceJpy: state.minBalanceJpy,
    minBalanceDate: state.minBalanceDate,
    firstRealNegativeDate: state.firstRealNegativeDate,
    warningLevel: state.willBeRealNegative
      ? "red"
      : state.events.some((event) => event.balance < 0)
        ? "yellow"
        : "none",
  }));

  return {
    totalBalance,
    minBalance,
    nextIncome: forecast.find((event) => event.type === "income") ?? null,
    nextExpense: forecast.find((event) => event.type === "expense") ?? null,
    overdueForecast,
    forecast,
    accountForecasts,
  };
}
