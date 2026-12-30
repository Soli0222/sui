import type { DataExportResponse } from "@sui/shared";
import { describe, expect, it, vi } from "vitest";
import { createTestClient, parseJson } from "../test-helpers/app";
import {
  createAccount,
  createBilling,
  createCreditCard,
  createDonation,
  createLoan,
  createRecurringItem,
  createSalaryRecord,
  createSubscription,
  createTransaction,
} from "../test-helpers/fixtures";
import { testPrisma } from "../test-helpers/db";

const client = createTestClient();

async function exportData() {
  const response = await client.get("/api/export");
  expect(response.status).toBe(200);
  return parseJson<DataExportResponse>(response);
}

async function seedBackupDataset() {
  const main = await createAccount(testPrisma, {
    name: "Main",
    balance: 250000,
    balanceOffset: 30000,
    lastReconciledAt: new Date("2026-06-30T10:00:00.000Z"),
    sortOrder: 1,
  });
  const savings = await createAccount(testPrisma, {
    name: "Savings",
    balance: 800000,
    sortOrder: 2,
  });
  const deletedAccount = await createAccount(testPrisma, {
    name: "Deleted",
    balance: 100,
    sortOrder: 99,
    deletedAt: new Date("2026-07-01T00:00:00.000Z"),
  });

  const activeCard = await createCreditCard(testPrisma, {
    name: "Main Card",
    accountId: main.id,
    settlementDay: 27,
    closingDay: 31,
    assumptions: [
      { amount: 120000, startMonth: "2026-08", endMonth: "2026-12" },
      { amount: 100000, startMonth: "2027-01", endMonth: null },
    ],
    sortOrder: 1,
  });
  const deletedCard = await createCreditCard(testPrisma, {
    name: "Deleted Card",
    accountId: deletedAccount.id,
    assumptionAmount: 1000,
    sortOrder: 2,
    deletedAt: new Date("2026-07-02T00:00:00.000Z"),
  });

  await createRecurringItem(testPrisma, {
    name: "Salary",
    type: "income",
    amount: 350000,
    dayOfMonth: 25,
    startDate: new Date("2026-01-01T00:00:00.000Z"),
    endDate: null,
    accountId: main.id,
    sortOrder: 1,
  });
  await createRecurringItem(testPrisma, {
    name: "Savings transfer",
    type: "transfer",
    amount: 50000,
    dayOfMonth: 1,
    accountId: main.id,
    transferToAccountId: savings.id,
    sortOrder: 2,
  });
  await createRecurringItem(testPrisma, {
    name: "External out",
    type: "transfer",
    amount: 10000,
    dayOfMonth: 2,
    accountId: main.id,
    transferToAccountId: null,
    sortOrder: 4,
  });
  await createRecurringItem(testPrisma, {
    name: "External in",
    type: "transfer",
    amount: 20000,
    dayOfMonth: 3,
    accountId: null,
    transferToAccountId: savings.id,
    sortOrder: 5,
  });
  await createRecurringItem(testPrisma, {
    name: "Deleted recurring",
    type: "expense",
    amount: 1000,
    dayOfMonth: 5,
    accountId: deletedAccount.id,
    sortOrder: 3,
    deletedAt: new Date("2026-07-03T00:00:00.000Z"),
  });

  await createSubscription(testPrisma, {
    name: "Cloud",
    amount: 1200,
    interval: 1,
    startDate: new Date("2026-01-01T00:00:00.000Z"),
    dayOfMonth: 10,
    paymentSource: "Main Card",
  });
  await createSubscription(testPrisma, {
    name: "Deleted subscription",
    amount: 500,
    startDate: new Date("2026-01-01T00:00:00.000Z"),
    dayOfMonth: 11,
    deletedAt: new Date("2026-07-03T00:00:00.000Z"),
  });

  await createSalaryRecord(testPrisma, {
    paidOn: new Date("2026-01-15T00:00:00.000Z"),
    kind: "salary",
    name: "January Salary",
    grossAmount: 400000,
    baseSalary: 370000,
    commutingAllowance: 10000,
    otherEarnings: 20000,
    healthInsurance: 20000,
    pensionInsurance: 30000,
    employmentInsurance: 2000,
    incomeTax: 25000,
    residentTax: 15000,
    otherDeductions: 0,
  });
  await createSalaryRecord(testPrisma, {
    paidOn: new Date("2026-06-15T00:00:00.000Z"),
    kind: "bonus",
    name: "Summer Bonus",
    grossAmount: 500000,
    healthInsurance: 0,
    pensionInsurance: 0,
    employmentInsurance: 0,
    incomeTax: 50000,
    residentTax: 20000,
    otherDeductions: 0,
    deletedAt: new Date("2026-07-03T00:00:00.000Z"),
  });

  await createDonation(testPrisma, {
    recipient: "Furusato City",
    amount: 20000,
    memo: "Rice set",
    donatedOn: new Date("2026-03-10T00:00:00.000Z"),
  });
  await createDonation(testPrisma, {
    recipient: "Deleted City",
    amount: 10000,
    donatedOn: new Date("2026-02-10T00:00:00.000Z"),
    deletedAt: new Date("2026-07-03T00:00:00.000Z"),
  });
  await testPrisma.orm.public.FurusatoSimulationInput.create({
    year: 2026,
    expectedBonusGross: 500000,
    otherIncome: 100000,
    otherDeductions: 50000,
  });

  await createLoan(testPrisma, {
    name: "Car loan",
    totalAmount: 600000,
    paymentCount: 24,
    startDate: new Date("2026-04-01T00:00:00.000Z"),
    accountId: main.id,
  });
  await createLoan(testPrisma, {
    name: "Card installment",
    totalAmount: 120000,
    paymentCount: 6,
    startDate: new Date("2026-05-01T00:00:00.000Z"),
    paymentMethod: "credit_card",
    accountId: null,
    deletedAt: new Date("2026-07-03T00:00:00.000Z"),
  });

  await createBilling(testPrisma, {
    yearMonth: "2026-06",
    settlementDate: new Date("2026-07-27T00:00:00.000Z"),
    items: [
      { creditCardId: activeCard.id, amount: 123456 },
      { creditCardId: deletedCard.id, amount: 7890 },
    ],
  });

  await createTransaction(testPrisma, {
    accountId: main.id,
    date: new Date("2026-06-15T00:00:00.000Z"),
    type: "expense",
    description: "Groceries",
    amount: 5400,
  });
  await createTransaction(testPrisma, {
    accountId: main.id,
    transferToAccountId: savings.id,
    date: new Date("2026-06-20T00:00:00.000Z"),
    type: "transfer",
    description: "Move money",
    amount: 20000,
  });
  await createTransaction(testPrisma, {
    accountId: deletedAccount.id,
    date: new Date("2026-06-21T00:00:00.000Z"),
    type: "adjustment",
    description: "Deleted adjustment",
    amount: 100,
    deletedAt: new Date("2026-07-03T00:00:00.000Z"),
  });

  await testPrisma.orm.public.Setting.where({ key: "forecast_months" }).updateFirst({ value: "18" });
}

describe("data transfer routes", () => {
  it("rejects every legacy spending field before replace changes data", async () => {
    await createAccount(testPrisma, { name: "Preserved account", balance: 12345 });
    const before = await exportData();
    const account = before.data.accounts[0];
    expect(account).toBeDefined();
    expect(before.data).not.toHaveProperty("spendingLedger");
    expect(account).not.toHaveProperty("supplementalBudgetEnabled");

    const oldBackups = [
      { ...before.data, spendingLedger: null },
      { ...before.data, spendingLedger: { version: 0, ledger: { schemaVersion: 1, requests: [] } } },
      { ...before.data, spendingLedger: { version: 1, ledger: { schemaVersion: 1,
        requests: [{ id: "legacy-request", fundingLinks: [] }] } } },
      { ...before.data, accounts: [{ ...account, supplementalBudgetEnabled: false }] },
      { ...before.data, accounts: [{ ...account, supplementalBudgetEnabled: true }] },
    ];
    for (const data of oldBackups) {
      const response = await client.post("/api/import", { formatVersion: 1, mode: "replace", data });
      expect(response.status).toBe(400);
      expect((await exportData()).data).toEqual(before.data);
    }
    expect((await client.post("/api/import", { formatVersion: 1, mode: "replace", data: before.data })).status).toBe(200);
    expect((await exportData()).data).toEqual(before.data);
  });

  it("returns 404 for retired spending API routes", async () => {
    expect((await client.get("/api/spending")).status).toBe(404);
    expect((await client.post("/api/spending/commands", { version: 0, command: {} })).status).toBe(404);
  });

  it("round-trips recurring amount history and accepts old backups", async () => {
    const account = await createAccount(testPrisma, { name: "Main" });
    const item = await createRecurringItem(testPrisma, {
      name: "Rent",
      accountId: account.id,
      amount: 80000,
      startDate: new Date("2026-01-01T00:00:00.000Z"),
    });
    await testPrisma.orm.public.RecurringItemAmountChange.create({
      recurringItemId: item.id,
      effectiveFrom: "2026-07-01",
      amount: 85000,
    });
    const backup = await exportData();
    expect(backup.data.recurringItems.find(entry => entry.id === item.id)?.amountChanges).toMatchObject([
      { amount: 85000, effectiveFrom: "2026-07-01T00:00:00.000Z" },
    ]);
    expect(
      (await client.post("/api/import", { formatVersion: 1, mode: "replace", data: backup.data })).status,
    ).toBe(200);
    expect((await exportData()).data.recurringItems).toEqual(backup.data.recurringItems);
    const oldData = {
      ...backup.data,
      recurringItems: backup.data.recurringItems.map(entry =>
        Object.fromEntries(Object.entries(entry).filter(([key]) => key !== "amountChanges")),
      ),
    };
    expect(
      (await client.post("/api/import", { formatVersion: 1, mode: "replace", data: oldData })).status,
    ).toBe(200);
    expect(
      (await exportData()).data.recurringItems.find(entry => entry.id === item.id)?.amountChanges,
    ).toEqual([]);
  });
  it("round-trips subscription price changes and accepts old backups without history", async () => {
    const subscription = await createSubscription(testPrisma, {
      name: "History",
      amount: 1000,
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      dayOfMonth: 1,
    });
    await testPrisma.orm.public.SubscriptionAmountChange.create({
      subscriptionId: subscription.id,
      effectiveFrom: "2026-07-01",
      amount: 1200,
    });
    const backup = await exportData();
    const exported = backup.data.subscriptions.find(item => item.id === subscription.id);
    expect(exported?.amountChanges).toMatchObject([
      { amount: 1200, effectiveFrom: "2026-07-01T00:00:00.000Z" },
    ]);
    expect(
      (await client.post("/api/import", { formatVersion: 1, mode: "replace", data: backup.data })).status,
    ).toBe(200);
    expect((await exportData()).data.subscriptions).toEqual(backup.data.subscriptions);

    const badData = {
      ...backup.data,
      subscriptions: backup.data.subscriptions.map(item => ({
        ...item,
        amountChanges: item.amountChanges?.map(change => ({
          ...change,
          subscriptionId: "11111111-1111-4111-a111-111111111111",
        })),
      })),
    };
    expect(
      (await client.post("/api/import", { formatVersion: 1, mode: "replace", data: badData })).status,
    ).toBe(400);
    expect((await exportData()).data.subscriptions).toEqual(backup.data.subscriptions);

    const oldData = {
      ...backup.data,
      subscriptions: backup.data.subscriptions.map(item =>
        Object.fromEntries(Object.entries(item).filter(([key]) => key !== "amountChanges")),
      ),
    };
    expect(
      (await client.post("/api/import", { formatVersion: 1, mode: "replace", data: oldData })).status,
    ).toBe(200);
    expect(
      (await exportData()).data.subscriptions.find(item => item.id === subscription.id)?.amountChanges,
    ).toEqual([]);
  });
  it("exports all data and restores it with a replace import", async () => {
    vi.setSystemTime(new Date("2026-07-03T15:00:00.000Z"));
    await seedBackupDataset();

    const exportResponse = await client.get("/api/export");
    const firstExport = await parseJson<DataExportResponse>(exportResponse);

    expect(exportResponse.status).toBe(200);
    expect(exportResponse.headers.get("Cache-Control")).toBe("private, no-store");
    expect(exportResponse.headers.get("Content-Disposition")).toBe(
      'attachment; filename="sui-export-20260704.json"',
    );
    expect(firstExport.formatVersion).toBe(1);
    expect(firstExport.exportedAt).toBe("2026-07-03T15:00:00.000Z");
    expect(firstExport.data.accounts.some((account) => account.deletedAt !== null)).toBe(true);
    expect(firstExport.data.creditCardBillings[0]?.items).toHaveLength(2);
    expect(firstExport.data.creditCards.find((card) => card.name === "Main Card")?.closingDay).toBe(31);
    expect(firstExport.data.creditCards.find((card) => card.name === "Main Card")?.assumptions).toEqual([
      { amount: 120000, startMonth: "2026-08", endMonth: "2026-12" },
      { amount: 100000, startMonth: "2027-01", endMonth: null },
    ]);
    expect(firstExport.data.salaryRecords.find((record) => record.name === "January Salary")).toMatchObject({
      baseSalary: 370000,
      commutingAllowance: 10000,
      otherEarnings: 20000,
    });

    await createAccount(testPrisma, {
      name: "Should be removed",
      balance: 999,
      sortOrder: 999,
    });

    const importResponse = await client.post("/api/import", {
      formatVersion: 1,
      mode: "replace",
      data: firstExport.data,
    });

    expect(importResponse.status).toBe(200);
    expect(await parseJson(importResponse)).toEqual({
      counts: {
        accounts: firstExport.data.accounts.length,
        recurringItems: firstExport.data.recurringItems.length,
        creditCards: firstExport.data.creditCards.length,
        creditCardBillings: firstExport.data.creditCardBillings.length,
        creditCardItems: firstExport.data.creditCardBillings.reduce((sum, billing) => sum + billing.items.length, 0),
        creditCardGoals: firstExport.data.creditCardGoals.length,
        creditCardGoalAmounts: firstExport.data.creditCardGoals.reduce((sum, goal) => sum + goal.amounts.length, 0),
        creditCardMonthlyUsages: firstExport.data.creditCardMonthlyUsages.length,
        subscriptions: firstExport.data.subscriptions.length,
        salaryRecords: firstExport.data.salaryRecords.length,
        donations: firstExport.data.donations.length,
        furusatoSimulationInputs: firstExport.data.furusatoSimulationInputs.length,
        loans: firstExport.data.loans.length,
        transactions: firstExport.data.transactions.length,
        people: firstExport.data.people.length,
        transactionSplits: firstExport.data.transactionSplits.length,
        splitShares: firstExport.data.splitShares.length,
        settlements: firstExport.data.settlements.length,
        settlementAllocations: firstExport.data.settlementAllocations.length,
        settings: firstExport.data.settings.length,
      },
    });

    const secondExport = await exportData();
    expect(secondExport).toEqual(firstExport);
  });

  it("restores offset timestamps by their UTC date like Prisma 7", async () => {
    await seedBackupDataset();
    const person = await testPrisma.orm.public.Person.create({ name: "Taro", sortOrder: 1 });
    const split = await testPrisma.orm.public.TransactionSplit.include("shares").create({
      date: "2026-06-22",
      description: "Lunch",
      memo: null,
      amount: 3000,
      method: "equal",
      ownRatio: 1,
      shares: rows => rows.create({ personId: person.id, amount: 1500 }),
    });
    await testPrisma.orm.public.Settlement.create({
      kind: "offset",
      personId: person.id,
      date: "2026-06-23",
      allocations: rows => rows.create({ shareId: split.shares[0].id, amount: 1000 }),
    });
    const backup = await exportData();
    const offsetData = structuredClone(backup.data);
    const offsetDateTime = (value: string) => {
      const nextDay = new Date(value);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      return `${nextDay.toISOString().slice(0, 10)}T00:30:00+09:00`;
    };
    const offsetNullableDateTime = (value: string | null) => value === null ? null : offsetDateTime(value);

    for (const item of offsetData.recurringItems) {
      item.startDate = offsetNullableDateTime(item.startDate);
      item.endDate = offsetNullableDateTime(item.endDate);
    }
    for (const subscription of offsetData.subscriptions) {
      subscription.startDate = offsetDateTime(subscription.startDate);
      subscription.endDate = offsetNullableDateTime(subscription.endDate);
    }
    for (const record of offsetData.salaryRecords) record.paidOn = offsetDateTime(record.paidOn);
    for (const donation of offsetData.donations) donation.donatedOn = offsetDateTime(donation.donatedOn);
    for (const loan of offsetData.loans) loan.startDate = offsetDateTime(loan.startDate);
    for (const billing of offsetData.creditCardBillings) billing.settlementDate = offsetNullableDateTime(billing.settlementDate);
    for (const transaction of offsetData.transactions) transaction.date = offsetDateTime(transaction.date);
    for (const transactionSplit of offsetData.transactionSplits) transactionSplit.date = offsetDateTime(transactionSplit.date);
    for (const settlement of offsetData.settlements) settlement.date = offsetDateTime(settlement.date);

    const response = await client.post("/api/import", {
      formatVersion: 1,
      mode: "replace",
      data: offsetData,
    });

    expect(response.status).toBe(200);
    expect((await exportData()).data).toEqual(backup.data);
  });

  it("restores transactions in batches below the PostgreSQL bind parameter limit", async () => {
    const account = await createAccount(testPrisma, { name: "Bulk import account" });
    const backup = await exportData();
    const transactions = Array.from({ length: 7000 }, (_, index) => ({
      id: `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`,
      accountId: account.id,
      transferToAccountId: null,
      forecastEventId: null,
      date: "2026-06-15T00:00:00.000Z",
      type: "expense" as const,
      description: `Bulk transaction ${index}`,
      amount: 1,
      deletedAt: null,
      createdAt: "2026-06-15T00:00:00.000Z",
    }));

    const response = await client.post("/api/import", {
      formatVersion: 1,
      mode: "replace",
      data: { ...backup.data, transactions },
    });

    expect(response.status).toBe(200);
    expect((await exportData()).data.transactions).toHaveLength(transactions.length);
  });

  it("imports an older backup without salary earnings breakdown fields", async () => {
    await seedBackupDataset();
    const backup = await exportData();
    const earningKeys = new Set([
      "baseSalary", "fixedOvertimeAllowance", "overtimeAllowance", "commutingAllowance", "employeeStockIncentivePaid",
      "holidayWorkAllowance", "onCallAllowance", "remoteWorkAllowance", "selectBenefitPayment", "otherEarnings",
    ]);
    const oldSalaryRecords = backup.data.salaryRecords.map((record) => Object.fromEntries(
      Object.entries(record).filter(([key]) => !earningKeys.has(key)),
    ));
    const response = await client.post("/api/import", { formatVersion: 1, mode: "replace", data: { ...backup.data, salaryRecords: oldSalaryRecords } });
    expect(response.status).toBe(200);
    const imported = await exportData();
    expect(imported.data.salaryRecords.find((record) => record.name === "January Salary")).toMatchObject({
      baseSalary: 0,
      commutingAllowance: 0,
      otherEarnings: 0,
    });
  });

  it("rejects an import with an earnings breakdown on a bonus record", async () => {
    await seedBackupDataset();
    const backup = await exportData();
    const data = structuredClone(backup.data);
    const bonus = data.salaryRecords.find((record) => record.name === "Summer Bonus");
    expect(bonus).toBeDefined();
    if (!bonus) throw new Error("bonus fixture missing");
    bonus.baseSalary = bonus.grossAmount;

    const response = await client.post("/api/import", { formatVersion: 1, mode: "replace", data });

    expect(response.status).toBe(400);
  });

  it("imports an older backup without an assumptions array as one unrestricted period", async () => {
    await seedBackupDataset();
    const backup = await exportData();
    const oldCards = backup.data.creditCards.map((card) => Object.fromEntries(
      Object.entries(card).filter(([key]) => key !== "assumptions"),
    ));
    const response = await client.post("/api/import", { formatVersion: 1, mode: "replace", data: { ...backup.data, creditCards: oldCards } });
    expect(response.status).toBe(200);
    const imported = await exportData();
    expect(imported.data.creditCards.every((card) => card.assumptions.length === 1
      && card.assumptions[0]?.amount === card.assumptionAmount
      && card.assumptions[0]?.startMonth === null && card.assumptions[0]?.endMonth === null)).toBe(true);
  });

  it.each([
    ["missing mode", { formatVersion: 1 }],
    ["wrong mode", { formatVersion: 1, mode: "merge" }],
  ])("returns 400 when import mode is invalid: %s", async (_name, body) => {
    const response = await client.post("/api/import", {
      ...body,
      data: {
        accounts: [],
        recurringItems: [],
        creditCards: [],
        creditCardBillings: [],
        subscriptions: [],
        salaryRecords: [],
        donations: [],
        furusatoSimulationInputs: [],
        loans: [],
        transactions: [],
        people: [],
        transactionSplits: [],
        splitShares: [],
        settlements: [],
        settlementAllocations: [],
        settings: [],
      },
    });

    expect(response.status).toBe(400);
  });

  it("returns 400 when import formatVersion is unsupported", async () => {
    const response = await client.post("/api/import", {
      formatVersion: 2,
      mode: "replace",
      data: {
        accounts: [],
        recurringItems: [],
        creditCards: [],
        creditCardBillings: [],
        subscriptions: [],
        salaryRecords: [],
        donations: [],
        furusatoSimulationInputs: [],
        loans: [],
        transactions: [],
        people: [],
        transactionSplits: [],
        splitShares: [],
        settlements: [],
        settlementAllocations: [],
        settings: [],
      },
    });

    expect(response.status).toBe(400);
  });

  it("returns 400 and keeps existing data when import mode is missing or not replace", async () => {
    vi.setSystemTime(new Date("2026-07-03T15:00:00.000Z"));
    await createAccount(testPrisma, {
      name: "Existing",
      balance: 1234,
      sortOrder: 1,
    });
    const before = await exportData();
    const emptyData = {
      accounts: [],
      recurringItems: [],
      creditCards: [],
      creditCardBillings: [],
      subscriptions: [],
      loans: [],
      transactions: [],
      settings: [],
    };

    const missingMode = await client.post("/api/import", {
      formatVersion: 1,
      data: emptyData,
    });
    const wrongMode = await client.post("/api/import", {
      formatVersion: 1,
      mode: "merge",
      data: emptyData,
    });

    expect(missingMode.status).toBe(400);
    expect(wrongMode.status).toBe(400);
    expect((await exportData()).data).toEqual(before.data);
  });

  it("keeps existing data when import data validation fails", async () => {
    vi.setSystemTime(new Date("2026-07-03T15:00:00.000Z"));
    await createAccount(testPrisma, {
      name: "Existing",
      balance: 1234,
      sortOrder: 1,
    });
    const before = await exportData();

    const response = await client.post("/api/import", {
      formatVersion: 1,
      mode: "replace",
      data: {
        accounts: "not-an-array",
        recurringItems: [],
        creditCards: [],
        creditCardBillings: [],
        subscriptions: [],
        salaryRecords: [],
        donations: [],
        furusatoSimulationInputs: [],
        loans: [],
        transactions: [],
        people: [],
        transactionSplits: [],
        splitShares: [],
        settlements: [],
        settlementAllocations: [],
        settings: [],
      },
    });

    expect(response.status).toBe(400);
    expect((await exportData()).data).toEqual(before.data);
  });

  it("imports legacy formatVersion 1 data without split-related keys", async () => {
    vi.setSystemTime(new Date("2026-07-03T15:00:00.000Z"));
    const main = await createAccount(testPrisma, {
      name: "Main",
      balance: 100000,
      sortOrder: 1,
    });
    await createTransaction(testPrisma, {
      accountId: main.id,
      date: new Date("2026-06-15T00:00:00.000Z"),
      type: "expense",
      description: "Coffee",
      amount: 500,
    });
    const exportResponse = await client.get("/api/export");
    const full = await parseJson<DataExportResponse>(exportResponse);

    const legacyData = { ...full.data };
    delete (legacyData as Record<string, unknown>).people;
    delete (legacyData as Record<string, unknown>).transactionSplits;
    delete (legacyData as Record<string, unknown>).splitShares;
    delete (legacyData as Record<string, unknown>).settlements;
    delete (legacyData as Record<string, unknown>).settlementAllocations;
    delete (legacyData as Record<string, unknown>).salaryRecords;
    delete (legacyData as Record<string, unknown>).donations;
    delete (legacyData as Record<string, unknown>).furusatoSimulationInputs;

    const response = await client.post("/api/import", {
      formatVersion: 1,
      mode: "replace",
      data: legacyData,
    });

    expect(response.status).toBe(200);

    const after = await exportData();
    expect(after.data.people).toHaveLength(0);
    expect(after.data.transactionSplits).toHaveLength(0);
    expect(after.data.splitShares).toHaveLength(0);
    expect(after.data.settlements).toHaveLength(0);
    expect(after.data.settlementAllocations).toHaveLength(0);
    expect(after.data.salaryRecords).toHaveLength(0);
    expect(after.data.donations).toHaveLength(0);
    expect(after.data.furusatoSimulationInputs).toHaveLength(0);
    expect(after.data.transactions[0]?.description).toBe("Coffee");
  });

  it("exports and imports weekly recurrence fields", async () => {
    vi.setSystemTime(new Date("2026-07-03T15:00:00.000Z"));
    const main = await createAccount(testPrisma, {
      name: "Main",
      balance: 250000,
      sortOrder: 1,
    });
    const weeklyRecurring = await createRecurringItem(testPrisma, {
      name: "Weekly",
      type: "expense",
      amount: 1000,
      recurrence: "weekly",
      dayOfWeek: 5,
      dayOfMonth: null,
      accountId: main.id,
      sortOrder: 1,
    });
    const weeklySubscription = await createSubscription(testPrisma, {
      name: "Weekly Sub",
      amount: 500,
      recurrence: "weekly",
      dayOfWeek: 0,
      dayOfMonth: null,
      interval: 1,
      startDate: new Date("2026-01-01T00:00:00.000Z"),
    });

    const firstExport = await exportData();
    const recurring = firstExport.data.recurringItems.find((item) => item.id === weeklyRecurring.id);
    const subscription = firstExport.data.subscriptions.find((item) => item.id === weeklySubscription.id);
    expect(recurring?.recurrence).toBe("weekly");
    expect(recurring?.dayOfWeek).toBe(5);
    expect(recurring?.dayOfMonth).toBeNull();
    expect(subscription?.recurrence).toBe("weekly");
    expect(subscription?.dayOfWeek).toBe(0);
    expect(subscription?.dayOfMonth).toBeNull();
    expect(subscription?.interval).toBe(1);

    await client.post("/api/import", {
      formatVersion: 1,
      mode: "replace",
      data: firstExport.data,
    });

    const secondExport = await exportData();
    expect(secondExport.data.recurringItems).toEqual(firstExport.data.recurringItems);
    expect(secondExport.data.subscriptions).toEqual(firstExport.data.subscriptions);
  });

  it("rejects import with inconsistent weekly fields", async () => {
    vi.setSystemTime(new Date("2026-07-03T15:00:00.000Z"));
    const before = await exportData();

    const response = await client.post("/api/import", {
      formatVersion: 1,
      mode: "replace",
      data: {
        ...before.data,
        recurringItems: [
          {
            id: "11111111-1111-4111-a111-111111111111",
            name: "Bad Weekly",
            type: "expense",
            amount: 1000,
            recurrence: "weekly",
            dayOfWeek: 5,
            dayOfMonth: 10,
            accountId: null,
            transferToAccountId: null,
            enabled: true,
            startDate: null,
            endDate: null,
            dateShiftPolicy: "none",
            sortOrder: 1,
            deletedAt: null,
            createdAt: "2026-07-01T00:00:00.000Z",
            updatedAt: "2026-07-01T00:00:00.000Z",
          },
        ],
      },
    });

    expect(response.status).toBe(400);
    expect((await exportData()).data).toEqual(before.data);
  });

  it("imports formatVersion 1 data without recurrence as monthly", async () => {
    vi.setSystemTime(new Date("2026-07-03T15:00:00.000Z"));
    const before = await exportData();

    const response = await client.post("/api/import", {
      formatVersion: 1,
      mode: "replace",
      data: {
        ...before.data,
        accounts: [
          {
            id: "11111111-1111-1111-a111-111111111111",
            name: "Main",
            balance: 100000,
            balanceOffset: 0,
            lastReconciledAt: null,
            currencyCode: "JPY",
            exchangeRateToJpy: 1,
            exchangeRateUpdatedAt: "2026-01-01T00:00:00.000Z",
            sortOrder: 1,
            deletedAt: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        recurringItems: [
          {
            id: "22222222-2222-4222-a222-222222222222",
            name: "Rent",
            type: "expense",
            amount: 80000,
            dayOfMonth: 27,
            accountId: "11111111-1111-1111-a111-111111111111",
            transferToAccountId: null,
            enabled: true,
            startDate: null,
            endDate: null,
            dateShiftPolicy: "none",
            sortOrder: 1,
            deletedAt: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        subscriptions: [
          {
            id: "33333333-3333-4333-a333-333333333333",
            name: "Cloud",
            amount: 1200,
            interval: 1,
            startDate: "2026-01-01T00:00:00.000Z",
            dayOfMonth: 10,
            endDate: null,
            paymentSource: "Card",
            deletedAt: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    });

    expect(response.status).toBe(200);

    const after = await exportData();
    const recurring = after.data.recurringItems.find((item) => item.id === "22222222-2222-4222-a222-222222222222");
    const subscription = after.data.subscriptions.find((item) => item.id === "33333333-3333-4333-a333-333333333333");

    expect(recurring).toMatchObject({
      recurrence: "monthly",
      dayOfMonth: 27,
      dayOfWeek: null,
    });
    expect(subscription).toMatchObject({
      recurrence: "monthly",
      interval: 1,
      dayOfMonth: 10,
      dayOfWeek: null,
    });
  });

  it("imports legacy subscriptions with intervalMonths and infers recurrence", async () => {
    vi.setSystemTime(new Date("2026-07-03T15:00:00.000Z"));
    const before = await exportData();

    const response = await client.post("/api/import", {
      formatVersion: 1,
      mode: "replace",
      data: {
        ...before.data,
        accounts: [
          {
            id: "11111111-1111-1111-a111-111111111111",
            name: "Main",
            balance: 100000,
            balanceOffset: 0,
            lastReconciledAt: null,
            currencyCode: "JPY",
            exchangeRateToJpy: 1,
            exchangeRateUpdatedAt: "2026-01-01T00:00:00.000Z",
            sortOrder: 1,
            deletedAt: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        subscriptions: [
          {
            id: "33333333-3333-4333-a333-333333333333",
            name: "Yearly Cloud",
            amount: 12000,
            intervalMonths: 12,
            startDate: "2026-01-10T00:00:00.000Z",
            dayOfMonth: 10,
            endDate: null,
            paymentSource: "Card",
            deletedAt: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "44444444-4444-4444-a444-444444444444",
            name: "Weekly Gym",
            amount: 500,
            intervalMonths: null,
            startDate: "2026-01-02T00:00:00.000Z",
            dayOfMonth: null,
            dayOfWeek: 5,
            endDate: null,
            paymentSource: "Card",
            deletedAt: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    });

    expect(response.status).toBe(200);

    const after = await exportData();
    const monthly = after.data.subscriptions.find((item) => item.id === "33333333-3333-4333-a333-333333333333");
    const weekly = after.data.subscriptions.find((item) => item.id === "44444444-4444-4444-a444-444444444444");

    expect(monthly).toMatchObject({
      recurrence: "monthly",
      interval: 12,
      dayOfMonth: 10,
      dayOfWeek: null,
    });
    expect(weekly).toMatchObject({
      recurrence: "weekly",
      interval: 1,
      dayOfWeek: 5,
      dayOfMonth: null,
    });
  });

  it("round-trips a one-time recurring item through export and replace import", async () => {
    vi.setSystemTime(new Date("2026-09-01T00:00:00.000Z"));
    const main = await createAccount(testPrisma, { name: "Main", balance: 100000, sortOrder: 1 });
    await createRecurringItem(testPrisma, {
      name: "One-time Bonus",
      type: "income",
      amount: 50000,
      dayOfMonth: 15,
      startDate: new Date("2026-09-15T00:00:00.000Z"),
      endDate: new Date("2026-09-15T00:00:00.000Z"),
      accountId: main.id,
      sortOrder: 1,
    });

    const first = await exportData();
    const before = first.data.recurringItems.find((item) => item.name === "One-time Bonus");
    expect(before).toMatchObject({
      recurrence: "monthly",
      interval: 1,
      startDate: "2026-09-15T00:00:00.000Z",
      endDate: "2026-09-15T00:00:00.000Z",
      dayOfMonth: 15,
    });

    const importResponse = await client.post("/api/import", {
      formatVersion: 1,
      mode: "replace",
      data: first.data,
    });
    expect(importResponse.status).toBe(200);

    const after = await exportData();
    const oneTime = after.data.recurringItems.find((item) => item.name === "One-time Bonus");
    expect(oneTime).toMatchObject({
      recurrence: "monthly",
      interval: 1,
      startDate: "2026-09-15T00:00:00.000Z",
      endDate: "2026-09-15T00:00:00.000Z",
      dayOfMonth: 15,
    });
  });
});
