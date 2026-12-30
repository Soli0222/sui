import { all } from "@sui/db";
import type { DataExportPayloadData } from "@sui/shared";
import type { TransactionClient } from "@sui/db";
import { prisma } from "../lib/db";
import type { ExportData } from "../schemas/data-transfer";

function parseDate(value: string) {
  return new Date(value);
}

function parseNullableDate(value: string | null) {
  return value === null ? null : parseDate(value);
}

// Prisma 7 stored the UTC date of these timestamps in date columns.
function parseDateOnly(value: string) {
  return parseDate(value).toISOString().slice(0, 10);
}

function parseNullableDateOnly(value: string | null) {
  return value === null ? null : parseDateOnly(value);
}

function toIsoString(value: Date | string) {
  if (typeof value === "string") return value + "T00:00:00.000Z";
  return value.toISOString();
}

function toNullableIsoString(value: Date | string | null) {
  return value === null ? null : toIsoString(value);
}

// PostgreSQL allows at most 65,535 bind parameters per statement; keep a safety margin.
const MAX_BIND_PARAMETERS_PER_INSERT = 60000;

async function insertInBatches<Row extends object>(
  collection: { createAndCount(rows: Row[]): Promise<unknown> },
  rows: Row[],
) {
  if (rows.length === 0) return;

  const inputColumnCount = Math.max(...rows.map(row => Object.keys(row).length));
  // Count one extra column for values the ORM generates during insert, such as CreditCardAssumption.id.
  const columnCount = inputColumnCount + 1;
  const batchSize = Math.max(1, Math.floor(MAX_BIND_PARAMETERS_PER_INSERT / columnCount));
  for (let start = 0; start < rows.length; start += batchSize) {
    await collection.createAndCount(rows.slice(start, start + batchSize));
  }
}

export async function buildExportData(prisma: TransactionClient): Promise<DataExportPayloadData> {
  const [
    accounts,
    recurringItems,
    creditCards,
    creditCardBillings,
    creditCardGoals,
    creditCardMonthlyUsages,
    subscriptions,
    salaryRecords,
    donations,
    furusatoSimulationInputs,
    loans,
    transactions,
    people,
    transactionSplits,
    splitShares,
    settlements,
    settlementAllocations,
    settings,
  ] = await Promise.all([
    prisma.orm.public.Account.orderBy([row => row.createdAt.asc(), row => row.id.asc()]).all(),
    prisma.orm.public.RecurringItem.orderBy([row => row.createdAt.asc(), row => row.id.asc()])
      .include("amountChanges", rows => rows.orderBy(row => row.effectiveFrom.asc()))
      .all(),
    prisma.orm.public.CreditCard.orderBy([row => row.createdAt.asc(), row => row.id.asc()])
      .include("assumptions", rows => rows.orderBy(row => row.sortOrder.asc()))
      .all(),
    prisma.orm.public.CreditCardBilling.orderBy([row => row.yearMonth.asc(), row => row.id.asc()])
      .include("items", rows => rows.orderBy([row => row.creditCardId.asc(), row => row.id.asc()]))
      .all(),
    prisma.orm.public.CreditCardGoal.orderBy([row => row.createdAt.asc(), row => row.id.asc()])
      .include("tiers", rows => rows.orderBy(row => row.sortOrder.asc()))
      .include("amounts", rows => rows.orderBy([row => row.asOf.asc(), row => row.createdAt.asc(), row => row.id.asc()]))
      .all(),
    prisma.orm.public.CreditCardMonthlyUsage.orderBy([row => row.yearMonth.asc(), row => row.creditCardId.asc(), row => row.status.asc()]).all(),
    prisma.orm.public.Subscription.orderBy([row => row.createdAt.asc(), row => row.id.asc()])
      .include("amountChanges", rows => rows.orderBy(row => row.effectiveFrom.asc()))
      .all(),
    prisma.orm.public.SalaryRecord.orderBy([
      row => row.paidOn.asc(),
      row => row.createdAt.asc(),
      row => row.id.asc(),
    ]).all(),
    prisma.orm.public.Donation.orderBy([
      row => row.donatedOn.asc(),
      row => row.createdAt.asc(),
      row => row.id.asc(),
    ]).all(),
    prisma.orm.public.FurusatoSimulationInput.orderBy([row => row.year.asc(), row => row.id.asc()]).all(),
    prisma.orm.public.Loan.orderBy([row => row.createdAt.asc(), row => row.id.asc()]).all(),
    prisma.orm.public.Transaction.orderBy([
      row => row.date.asc(),
      row => row.createdAt.asc(),
      row => row.id.asc(),
    ]).all(),
    prisma.orm.public.Person.orderBy([row => row.createdAt.asc(), row => row.id.asc()]).all(),
    prisma.orm.public.TransactionSplit.orderBy([row => row.createdAt.asc(), row => row.id.asc()]).all(),
    prisma.orm.public.SplitShare.orderBy(row => row.id.asc()).all(),
    prisma.orm.public.Settlement.orderBy([row => row.date.asc(), row => row.id.asc()]).all(),
    prisma.orm.public.SettlementAllocation.orderBy(row => row.id.asc()).all(),
    prisma.orm.public.Setting.orderBy(row => row.key.asc()).all(),
  ]);

  return {
    accounts: accounts.map((account) => ({
      ...account,
      lastReconciledAt: toNullableIsoString(account.lastReconciledAt),
      exchangeRateUpdatedAt: toIsoString(account.exchangeRateUpdatedAt),
      deletedAt: toNullableIsoString(account.deletedAt),
      createdAt: toIsoString(account.createdAt),
      updatedAt: toIsoString(account.updatedAt),
    })),
    recurringItems: recurringItems.map((item) => ({
      ...item,
      amountChanges: item.amountChanges.map((change) => ({ ...change,
        effectiveFrom: toIsoString(change.effectiveFrom),
        createdAt: toIsoString(change.createdAt),
        updatedAt: toIsoString(change.updatedAt),
      })),
      startDate: toNullableIsoString(item.startDate),
      endDate: toNullableIsoString(item.endDate),
      deletedAt: toNullableIsoString(item.deletedAt),
      createdAt: toIsoString(item.createdAt),
      updatedAt: toIsoString(item.updatedAt),
    })),
    creditCards: creditCards.map((card) => ({
      ...card,
      assumptions: card.assumptions.map((period) => ({ amount: period.amount, startMonth: period.startMonth, endMonth: period.endMonth })),
      deletedAt: toNullableIsoString(card.deletedAt),
      createdAt: toIsoString(card.createdAt),
      updatedAt: toIsoString(card.updatedAt),
    })),
    creditCardBillings: creditCardBillings.map((billing) => ({
      ...billing,
      settlementDate: toNullableIsoString(billing.settlementDate),
      createdAt: toIsoString(billing.createdAt),
      updatedAt: toIsoString(billing.updatedAt),
      items: billing.items.map((item) => ({
        ...item,
        updatedAt: toIsoString(item.updatedAt),
      })),
    })),
    creditCardGoals: creditCardGoals.map((goal) => ({
      ...goal,
      periodStart: toIsoString(goal.periodStart),
      periodEnd: toIsoString(goal.periodEnd),
      entryDeadline: toNullableIsoString(goal.entryDeadline),
      tiers: goal.tiers.map((tier) => ({ threshold: tier.threshold, reward: tier.reward })),
      amounts: goal.amounts.map((amount) => ({
        ...amount,
        asOf: toIsoString(amount.asOf),
        confirmedOn: toNullableIsoString(amount.confirmedOn),
        createdAt: toIsoString(amount.createdAt),
      })),
      deletedAt: toNullableIsoString(goal.deletedAt),
      createdAt: toIsoString(goal.createdAt),
      updatedAt: toIsoString(goal.updatedAt),
    })),
    creditCardMonthlyUsages: creditCardMonthlyUsages.map((usage) => ({
      ...usage,
      asOf: toIsoString(usage.asOf),
      confirmedOn: toNullableIsoString(usage.confirmedOn),
      createdAt: toIsoString(usage.createdAt),
      updatedAt: toIsoString(usage.updatedAt),
    })),
    subscriptions: subscriptions.map((subscription) => ({
      ...subscription,
      amountChanges: subscription.amountChanges.map((change) => ({
        ...change,
        effectiveFrom: toIsoString(change.effectiveFrom),
        createdAt: toIsoString(change.createdAt),
        updatedAt: toIsoString(change.updatedAt),
      })),
      startDate: toIsoString(subscription.startDate),
      endDate: toNullableIsoString(subscription.endDate),
      exchangeRateUpdatedAt: toIsoString(subscription.exchangeRateUpdatedAt),
      deletedAt: toNullableIsoString(subscription.deletedAt),
      createdAt: toIsoString(subscription.createdAt),
      updatedAt: toIsoString(subscription.updatedAt),
    })),
    salaryRecords: salaryRecords.map((record) => ({
      ...record,
      paidOn: toIsoString(record.paidOn),
      deletedAt: toNullableIsoString(record.deletedAt),
      createdAt: toIsoString(record.createdAt),
      updatedAt: toIsoString(record.updatedAt),
    })),
    donations: donations.map((donation) => ({
      ...donation,
      donatedOn: toIsoString(donation.donatedOn),
      deletedAt: toNullableIsoString(donation.deletedAt),
      createdAt: toIsoString(donation.createdAt),
      updatedAt: toIsoString(donation.updatedAt),
    })),
    furusatoSimulationInputs: furusatoSimulationInputs.map((input) => ({
      ...input,
      createdAt: toIsoString(input.createdAt),
      updatedAt: toIsoString(input.updatedAt),
    })),
    loans: loans.map((loan) => ({
      ...loan,
      startDate: toIsoString(loan.startDate),
      deletedAt: toNullableIsoString(loan.deletedAt),
      createdAt: toIsoString(loan.createdAt),
      updatedAt: toIsoString(loan.updatedAt),
    })),
    transactions: transactions.map((transaction) => ({
      ...transaction,
      date: toIsoString(transaction.date),
      deletedAt: toNullableIsoString(transaction.deletedAt),
      createdAt: toIsoString(transaction.createdAt),
    })),
    people: people.map((person) => ({
      ...person,
      deletedAt: toNullableIsoString(person.deletedAt),
      createdAt: toIsoString(person.createdAt),
      updatedAt: toIsoString(person.updatedAt),
    })),
    transactionSplits: transactionSplits.map((split) => ({
      ...split,
      date: toIsoString(split.date),
      createdAt: toIsoString(split.createdAt),
      updatedAt: toIsoString(split.updatedAt),
    })),
    splitShares: splitShares.map((share) => ({
      ...share,
      ratio: share.ratio,
      amount: share.amount,
    })),
    settlements: settlements.map((settlement) => ({
      ...settlement,
      date: toIsoString(settlement.date),
      createdAt: toIsoString(settlement.createdAt),
    })),
    settlementAllocations: settlementAllocations.map((allocation) => ({
      ...allocation,
      amount: allocation.amount,
    })),
    settings: settings.map((setting) => ({
      ...setting,
      updatedAt: toIsoString(setting.updatedAt),
    })),
  };
}

export async function replaceAllData(data: ExportData) {
  const creditCardItems = data.creditCardBillings.flatMap((billing) => billing.items);
  const creditCardGoalAmounts = data.creditCardGoals.flatMap((goal) => goal.amounts);

  await prisma.transaction(async (tx) => {
    await tx.orm.public.SettlementAllocation.where(all()).deleteAndCount();
    await tx.orm.public.Settlement.where(all()).deleteAndCount();
    await tx.orm.public.SplitShare.where(all()).deleteAndCount();
    await tx.orm.public.TransactionSplit.where(all()).deleteAndCount();
    await tx.orm.public.Transaction.where(all()).deleteAndCount();
    await tx.orm.public.CreditCardItem.where(all()).deleteAndCount();
    await tx.orm.public.CreditCardBilling.where(all()).deleteAndCount();
    await tx.orm.public.RecurringItem.where(all()).deleteAndCount();
    await tx.orm.public.Subscription.where(all()).deleteAndCount();
    await tx.orm.public.SalaryRecord.where(all()).deleteAndCount();
    await tx.orm.public.Donation.where(all()).deleteAndCount();
    await tx.orm.public.FurusatoSimulationInput.where(all()).deleteAndCount();
    await tx.orm.public.CreditCardGoalAmount.where(all()).deleteAndCount();
    await tx.orm.public.CreditCardGoalTier.where(all()).deleteAndCount();
    await tx.orm.public.CreditCardGoal.where(all()).deleteAndCount();
    await tx.orm.public.CreditCardMonthlyUsage.where(all()).deleteAndCount();
    await tx.orm.public.CreditCard.where(all()).deleteAndCount();
    await tx.orm.public.Loan.where(all()).deleteAndCount();
    await tx.orm.public.Person.where(all()).deleteAndCount();
    await tx.orm.public.Account.where(all()).deleteAndCount();
    await tx.orm.public.Setting.where(all()).deleteAndCount();

    if (data.accounts.length > 0) {
      await insertInBatches(tx.orm.public.Account,
        data.accounts.map(account => ({
          id: account.id,
          name: account.name,
          balance: account.balance,
          balanceOffset: account.balanceOffset,
          lastReconciledAt: parseNullableDate(account.lastReconciledAt),
          currencyCode: account.currencyCode,
          exchangeRateToJpy: account.exchangeRateToJpy,
          exchangeRateUpdatedAt: parseDate(account.exchangeRateUpdatedAt),
          sortOrder: account.sortOrder,
          deletedAt: parseNullableDate(account.deletedAt),
          createdAt: parseDate(account.createdAt),
          updatedAt: parseDate(account.updatedAt),
        })),
      );
    }

    if (data.recurringItems.length > 0) {
      await insertInBatches(tx.orm.public.RecurringItem,
        data.recurringItems.map(item => ({
          id: item.id,
          name: item.name,
          type: item.type,
          amount: item.amount,
          recurrence: item.recurrence,
          interval: item.interval,
          dayOfMonth: item.dayOfMonth,
          dayOfWeek: item.dayOfWeek,
          accountId: item.accountId,
          transferToAccountId: item.transferToAccountId,
          enabled: item.enabled,
          startDate: parseNullableDateOnly(item.startDate),
          endDate: parseNullableDateOnly(item.endDate),
          dateShiftPolicy: item.dateShiftPolicy,
          sortOrder: item.sortOrder,
          deletedAt: parseNullableDate(item.deletedAt),
          createdAt: parseDate(item.createdAt),
          updatedAt: parseDate(item.updatedAt),
        })),
      );
      const changes = data.recurringItems.flatMap((item) => item.amountChanges);
      if (changes.length > 0) {
        await insertInBatches(tx.orm.public.RecurringItemAmountChange,
          changes.map(change => ({
            id: change.id,
            recurringItemId: change.recurringItemId,
            effectiveFrom: parseDateOnly(change.effectiveFrom),
            amount: change.amount,
            createdAt: parseDate(change.createdAt),
            updatedAt: parseDate(change.updatedAt),
          })),
        );
      }
    }

    if (data.creditCards.length > 0) {
      await insertInBatches(tx.orm.public.CreditCard,
        data.creditCards.map(card => ({
          id: card.id,
          name: card.name,
          settlementDay: card.settlementDay,
          closingDay: card.closingDay,
          accountId: card.accountId,
          assumptionAmount: card.assumptionAmount,
          dateShiftPolicy: card.dateShiftPolicy,
          sortOrder: card.sortOrder,
          deletedAt: parseNullableDate(card.deletedAt),
          createdAt: parseDate(card.createdAt),
          updatedAt: parseDate(card.updatedAt),
        })),
      );
      const assumptions = data.creditCards.flatMap((card) => (card.assumptions ?? [{ amount: card.assumptionAmount, startMonth: null, endMonth: null }])
        .map((period, sortOrder) => ({ creditCardId: card.id, ...period, sortOrder })));
      if (assumptions.length > 0) {
        await insertInBatches(tx.orm.public.CreditCardAssumption, assumptions);
      }
    }

    if (data.creditCardGoals.length > 0) {
      await insertInBatches(tx.orm.public.CreditCardGoal,
        data.creditCardGoals.map(goal => ({
          id: goal.id,
          creditCardId: goal.creditCardId,
          kind: goal.kind,
          name: goal.name,
          periodStart: parseDateOnly(goal.periodStart),
          periodEnd: parseDateOnly(goal.periodEnd),
          entryStatus: goal.entryStatus,
          entryDeadline: parseNullableDateOnly(goal.entryDeadline),
          tierMode: goal.tierMode,
          stepAmount: goal.stepAmount,
          stepMaxCount: goal.stepMaxCount,
          stepReward: goal.stepReward,
          conditionNote: goal.conditionNote,
          sortOrder: goal.sortOrder,
          deletedAt: parseNullableDate(goal.deletedAt),
          createdAt: parseDate(goal.createdAt),
          updatedAt: parseDate(goal.updatedAt),
        })),
      );
      const tiers = data.creditCardGoals.flatMap((goal) => goal.tiers.map((tier, sortOrder) => ({ goalId: goal.id, threshold: tier.threshold, reward: tier.reward, sortOrder })));
      if (tiers.length > 0) {
        await insertInBatches(tx.orm.public.CreditCardGoalTier, tiers);
      }
      if (creditCardGoalAmounts.length > 0) {
        await insertInBatches(tx.orm.public.CreditCardGoalAmount,
          creditCardGoalAmounts.map(amount => ({
            id: amount.id,
            goalId: amount.goalId,
            status: amount.status,
            amount: amount.amount,
            asOf: parseDateOnly(amount.asOf),
            confirmedOn: parseNullableDateOnly(amount.confirmedOn),
            memo: amount.memo,
            createdAt: parseDate(amount.createdAt),
          })),
        );
      }
    }

    if (data.creditCardMonthlyUsages.length > 0) {
      await insertInBatches(tx.orm.public.CreditCardMonthlyUsage,
        data.creditCardMonthlyUsages.map(usage => ({
          id: usage.id,
          creditCardId: usage.creditCardId,
          yearMonth: usage.yearMonth,
          status: usage.status,
          amount: usage.amount,
          asOf: parseDateOnly(usage.asOf),
          confirmedOn: parseNullableDateOnly(usage.confirmedOn),
          createdAt: parseDate(usage.createdAt),
          updatedAt: parseDate(usage.updatedAt),
        })),
      );
    }

    if (data.subscriptions.length > 0) {
      await insertInBatches(tx.orm.public.Subscription,
        data.subscriptions.map(subscription => ({
          id: subscription.id,
          name: subscription.name,
          amount: subscription.amount,
          currencyCode: subscription.currencyCode,
          exchangeRateToJpy: subscription.exchangeRateToJpy,
          exchangeRateUpdatedAt: parseDate(subscription.exchangeRateUpdatedAt),
          recurrence: subscription.recurrence,
          interval: subscription.interval,
          startDate: parseDateOnly(subscription.startDate),
          dayOfMonth: subscription.dayOfMonth,
          dayOfWeek: subscription.dayOfWeek,
          endDate: parseNullableDateOnly(subscription.endDate),
          paymentSource: subscription.paymentSource,
          deletedAt: parseNullableDate(subscription.deletedAt),
          createdAt: parseDate(subscription.createdAt),
          updatedAt: parseDate(subscription.updatedAt),
        })),
      );
      const changes = data.subscriptions.flatMap((subscription) => subscription.amountChanges);
      if (changes.length > 0) {
        await insertInBatches(tx.orm.public.SubscriptionAmountChange,
          changes.map(change => ({
            id: change.id,
            subscriptionId: change.subscriptionId,
            effectiveFrom: parseDateOnly(change.effectiveFrom),
            amount: change.amount,
            createdAt: parseDate(change.createdAt),
            updatedAt: parseDate(change.updatedAt),
          })),
        );
      }
    }

    if (data.salaryRecords.length > 0) {
      await insertInBatches(tx.orm.public.SalaryRecord,
        data.salaryRecords.map(record => ({
          id: record.id,
          paidOn: parseDateOnly(record.paidOn),
          kind: record.kind,
          name: record.name,
          grossAmount: record.grossAmount,
          baseSalary: record.baseSalary,
          fixedOvertimeAllowance: record.fixedOvertimeAllowance,
          overtimeAllowance: record.overtimeAllowance,
          commutingAllowance: record.commutingAllowance,
          employeeStockIncentivePaid: record.employeeStockIncentivePaid,
          holidayWorkAllowance: record.holidayWorkAllowance,
          onCallAllowance: record.onCallAllowance,
          remoteWorkAllowance: record.remoteWorkAllowance,
          selectBenefitPayment: record.selectBenefitPayment,
          otherEarnings: record.otherEarnings,
          healthInsurance: record.healthInsurance,
          pensionInsurance: record.pensionInsurance,
          employmentInsurance: record.employmentInsurance,
          childcareSupportLevy: record.childcareSupportLevy,
          incomeTax: record.incomeTax,
          residentTax: record.residentTax,
          yearEndTaxAdjustment: record.yearEndTaxAdjustment,
          employeeStockContribution: record.employeeStockContribution,
          employeeStockIncentive: record.employeeStockIncentive,
          dcMatchingContribution: record.dcMatchingContribution,
          otherDeductions: record.otherDeductions,
          deletedAt: parseNullableDate(record.deletedAt),
          createdAt: parseDate(record.createdAt),
          updatedAt: parseDate(record.updatedAt),
        })),
      );
    }

    if (data.donations.length > 0) {
      await insertInBatches(tx.orm.public.Donation,
        data.donations.map(donation => ({
          id: donation.id,
          recipient: donation.recipient,
          amount: donation.amount,
          memo: donation.memo,
          donatedOn: parseDateOnly(donation.donatedOn),
          deletedAt: parseNullableDate(donation.deletedAt),
          createdAt: parseDate(donation.createdAt),
          updatedAt: parseDate(donation.updatedAt),
        })),
      );
    }

    if (data.furusatoSimulationInputs.length > 0) {
      await insertInBatches(tx.orm.public.FurusatoSimulationInput,
        data.furusatoSimulationInputs.map(input => ({
          id: input.id,
          year: input.year,
          expectedBonusGross: input.expectedBonusGross,
          otherIncome: input.otherIncome,
          otherDeductions: input.otherDeductions,
          createdAt: parseDate(input.createdAt),
          updatedAt: parseDate(input.updatedAt),
        })),
      );
    }

    if (data.loans.length > 0) {
      await insertInBatches(tx.orm.public.Loan,
        data.loans.map(loan => ({
          id: loan.id,
          name: loan.name,
          totalAmount: loan.totalAmount,
          startDate: parseDateOnly(loan.startDate),
          paymentCount: loan.paymentCount,
          dateShiftPolicy: loan.dateShiftPolicy,
          paymentMethod: loan.paymentMethod,
          accountId: loan.accountId,
          deletedAt: parseNullableDate(loan.deletedAt),
          createdAt: parseDate(loan.createdAt),
          updatedAt: parseDate(loan.updatedAt),
        })),
      );
    }

    if (data.people.length > 0) {
      await insertInBatches(tx.orm.public.Person,
        data.people.map(person => ({
          id: person.id,
          name: person.name,
          memo: person.memo,
          sortOrder: person.sortOrder,
          deletedAt: parseNullableDate(person.deletedAt),
          createdAt: parseDate(person.createdAt),
          updatedAt: parseDate(person.updatedAt),
        })),
      );
    }

    if (data.creditCardBillings.length > 0) {
      await insertInBatches(tx.orm.public.CreditCardBilling,
        data.creditCardBillings.map(billing => ({
          id: billing.id,
          yearMonth: billing.yearMonth,
          settlementDate: parseNullableDateOnly(billing.settlementDate),
          createdAt: parseDate(billing.createdAt),
          updatedAt: parseDate(billing.updatedAt),
        })),
      );
    }

    if (creditCardItems.length > 0) {
      await insertInBatches(tx.orm.public.CreditCardItem,
        creditCardItems.map(item => ({
          id: item.id,
          billingId: item.billingId,
          creditCardId: item.creditCardId,
          amount: item.amount,
          updatedAt: parseDate(item.updatedAt),
        })),
      );
    }

    if (data.transactions.length > 0) {
      await insertInBatches(tx.orm.public.Transaction,
        data.transactions.map(transaction => ({
          id: transaction.id,
          accountId: transaction.accountId,
          transferToAccountId: transaction.transferToAccountId,
          forecastEventId: transaction.forecastEventId,
          date: parseDateOnly(transaction.date),
          type: transaction.type,
          description: transaction.description,
          amount: transaction.amount,
          deletedAt: parseNullableDate(transaction.deletedAt),
          createdAt: parseDate(transaction.createdAt),
        })),
      );
    }

    if (data.transactionSplits.length > 0) {
      await insertInBatches(tx.orm.public.TransactionSplit,
        data.transactionSplits.map(split => ({
          id: split.id,
          date: parseDateOnly(split.date),
          description: split.description,
          memo: split.memo,
          amount: split.amount,
          method: split.method,
          ownRatio: split.ownRatio,
          createdAt: parseDate(split.createdAt),
          updatedAt: parseDate(split.updatedAt),
        })),
      );
    }

    if (data.splitShares.length > 0) {
      await insertInBatches(tx.orm.public.SplitShare,
        data.splitShares.map(share => ({
          id: share.id,
          splitId: share.splitId,
          personId: share.personId,
          ratio: share.ratio,
          amount: share.amount,
        })),
      );
    }

    if (data.settlements.length > 0) {
      await insertInBatches(tx.orm.public.Settlement,
        data.settlements.map(settlement => ({
          id: settlement.id,
          kind: settlement.kind,
          personId: settlement.personId,
          transactionId: settlement.transactionId,
          date: parseDateOnly(settlement.date),
          note: settlement.note,
          createdAt: parseDate(settlement.createdAt),
        })),
      );
    }

    if (data.settlementAllocations.length > 0) {
      await insertInBatches(tx.orm.public.SettlementAllocation,
        data.settlementAllocations.map(allocation => ({
          id: allocation.id,
          settlementId: allocation.settlementId,
          shareId: allocation.shareId,
          amount: allocation.amount,
        })),
      );
    }

    if (data.settings.length > 0) {
      await insertInBatches(tx.orm.public.Setting,
        data.settings.map(setting => ({
          key: setting.key,
          value: setting.value,
          updatedAt: parseDate(setting.updatedAt),
        })),
      );
    }
  });

  return {
    accounts: data.accounts.length,
    recurringItems: data.recurringItems.length,
    creditCards: data.creditCards.length,
    creditCardBillings: data.creditCardBillings.length,
    creditCardItems: creditCardItems.length,
    creditCardGoals: data.creditCardGoals.length,
    creditCardGoalAmounts: creditCardGoalAmounts.length,
    creditCardMonthlyUsages: data.creditCardMonthlyUsages.length,
    subscriptions: data.subscriptions.length,
    salaryRecords: data.salaryRecords.length,
    donations: data.donations.length,
    furusatoSimulationInputs: data.furusatoSimulationInputs.length,
    loans: data.loans.length,
    transactions: data.transactions.length,
    people: data.people.length,
    transactionSplits: data.transactionSplits.length,
    splitShares: data.splitShares.length,
    settlements: data.settlements.length,
    settlementAllocations: data.settlementAllocations.length,
    settings: data.settings.length,
  };
}
