import { describe, expect, it } from "vitest";
import { createTestClient, parseJson } from "../test-helpers/app";
import { createAccount, createTransaction } from "../test-helpers/fixtures";
import { testPrisma } from "../test-helpers/db";

const client = createTestClient();

describe("transactions routes", () => {
  it("returns paginated transactions filtered by account and sorted by date desc", async () => {
    const checking = await createAccount(testPrisma, {
      name: "Checking",
      balance: 1000,
      sortOrder: 1,
    });
    const savings = await createAccount(testPrisma, {
      name: "Savings",
      balance: 1000,
      sortOrder: 2,
    });

    await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-10T00:00:00.000Z"),
      description: "Older",
      amount: 100,
      type: "expense",
    });
    const latest = await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-12T00:00:00.000Z"),
      description: "Latest",
      amount: 200,
      type: "income",
    });
    await createTransaction(testPrisma, {
      accountId: savings.id,
      date: new Date("2026-03-11T00:00:00.000Z"),
      description: "Other account",
      amount: 300,
      type: "income",
    });

    const response = await client.get(
      `/api/transactions?page=1&limit=1&accountId=${checking.id}`,
    );
    const body = await parseJson<{
      items: Array<{ id: string; accountName: string }>;
      page: number;
      limit: number;
      total: number;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.page).toBe(1);
    expect(body.limit).toBe(1);
    expect(body.total).toBe(2);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      id: latest.id,
      accountName: "Checking",
    });
  });

  it("returns transaction currency metadata and JPY-converted amounts", async () => {
    const usd = await createAccount(testPrisma, {
      name: "USD Wallet",
      balance: 100000,
      currencyCode: "USD",
      exchangeRateToJpy: 150,
      sortOrder: 1,
    });
    const transaction = await createTransaction(testPrisma, {
      accountId: usd.id,
      date: new Date("2026-03-12T00:00:00.000Z"),
      description: "Coffee",
      amount: 1250,
      type: "expense",
    });

    const response = await client.get(`/api/transactions?accountId=${usd.id}`);
    const body = await parseJson<{
      items: Array<{ id: string; currencyCode: string; amountJpy: number }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.items).toEqual([
      expect.objectContaining({
        id: transaction.id,
        currencyCode: "USD",
        amountJpy: 1875,
      }),
    ]);
  });

  it("filters transactions by an inclusive date range", async () => {
    const account = await createAccount(testPrisma, {
      name: "Checking",
      balance: 1000,
      sortOrder: 1,
    });

    await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-01-31T00:00:00.000Z"),
      description: "Outside",
      amount: 100,
      type: "expense",
    });
    const firstMatch = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-02-01T00:00:00.000Z"),
      description: "Range start",
      amount: 200,
      type: "expense",
    });
    const secondMatch = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-02-28T00:00:00.000Z"),
      description: "Range end",
      amount: 300,
      type: "income",
    });
    await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-01T00:00:00.000Z"),
      description: "After range",
      amount: 400,
      type: "income",
    });

    const response = await client.get(
      `/api/transactions?accountId=${account.id}&startDate=2026-02-01&endDate=2026-02-28`,
    );
    const body = await parseJson<{
      items: Array<{ id: string }>;
      total: number;
      limit: number;
      page: number;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.page).toBe(1);
    expect(body.limit).toBe(20);
    expect(body.total).toBe(2);
    expect(body.items.map((item) => item.id)).toEqual([secondMatch.id, firstMatch.id]);
  });

  it("includes inbound transfers when filtering by account", async () => {
    const checking = await createAccount(testPrisma, {
      name: "Checking",
      balance: 1000,
      sortOrder: 1,
    });
    const savings = await createAccount(testPrisma, {
      name: "Savings",
      balance: 1000,
      sortOrder: 2,
    });

    const incomingTransfer = await createTransaction(testPrisma, {
      accountId: savings.id,
      transferToAccountId: checking.id,
      date: new Date("2026-03-11T00:00:00.000Z"),
      description: "入金移動",
      amount: 300,
      type: "transfer",
    });

    const response = await client.get(`/api/transactions?accountId=${checking.id}`);
    const body = await parseJson<{
      items: Array<{ id: string; transferToAccountName: string | null }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: incomingTransfer.id,
        transferToAccountName: "Checking",
      }),
    ]));
  });

  it("rejects invalid transaction list queries", async () => {
    const invalidDate = await client.get("/api/transactions?startDate=2026-02-30");
    const invalidLimit = await client.get("/api/transactions?limit=101");
    const invalidRange = await client.get(
      "/api/transactions?startDate=2026-03-02&endDate=2026-03-01",
    );

    expect(invalidDate.status).toBe(400);
    expect(await parseJson(invalidDate)).toEqual({
      error: "Validation failed",
      details: {
        formErrors: [],
        fieldErrors: {
          startDate: ["startDate must be YYYY-MM-DD"],
        },
      },
    });

    expect(invalidLimit.status).toBe(400);
    expect(await parseJson(invalidLimit)).toEqual({
      error: "Validation failed",
      details: {
        formErrors: [],
        fieldErrors: {
          limit: ["limit must be less than or equal to 100"],
        },
      },
    });

    expect(invalidRange.status).toBe(400);
    expect(await parseJson(invalidRange)).toEqual({
      error: "Validation failed",
      details: {
        formErrors: [],
        fieldErrors: {
          startDate: ["startDate must be less than or equal to endDate"],
        },
      },
    });
  });

  it("returns balance history for a selected account including incoming and outgoing transfers", async () => {
    const checking = await createAccount(testPrisma, {
      name: "Checking",
      balance: 1250,
      sortOrder: 1,
    });
    const savings = await createAccount(testPrisma, {
      name: "Savings",
      balance: 500,
      sortOrder: 2,
    });

    await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-01T00:00:00.000Z"),
      description: "給与",
      amount: 500,
      type: "income",
    });
    await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-05T00:00:00.000Z"),
      description: "家賃",
      amount: 200,
      type: "expense",
    });
    await createTransaction(testPrisma, {
      accountId: checking.id,
      transferToAccountId: savings.id,
      date: new Date("2026-03-10T00:00:00.000Z"),
      description: "貯金へ移動",
      amount: 100,
      type: "transfer",
    });
    await createTransaction(testPrisma, {
      accountId: savings.id,
      transferToAccountId: checking.id,
      date: new Date("2026-03-12T00:00:00.000Z"),
      description: "戻し入れ",
      amount: 300,
      type: "transfer",
    });
    await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-15T00:00:00.000Z"),
      description: "昼食",
      amount: 50,
      type: "expense",
    });

    const response = await client.get(
      `/api/transactions/balance-history?accountId=${checking.id}&startDate=2026-03-01&endDate=2026-03-12`,
    );
    const body = await parseJson<{
      points: Array<{ date: string; balance: number; description: string }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.points).toEqual([
      expect.objectContaining({ date: "2026-03-01", balance: 1300, description: "給与" }),
      expect.objectContaining({ date: "2026-03-05", balance: 1100, description: "家賃" }),
      expect.objectContaining({ date: "2026-03-10", balance: 1000, description: "貯金へ移動" }),
      expect.objectContaining({ date: "2026-03-12", balance: 1300, description: "戻し入れ" }),
    ]);
  });

  it("returns total balance history and keeps transfers neutral", async () => {
    const checking = await createAccount(testPrisma, {
      name: "Checking",
      balance: 1150,
      sortOrder: 1,
    });
    const savings = await createAccount(testPrisma, {
      name: "Savings",
      balance: 800,
      sortOrder: 2,
    });

    await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-01T00:00:00.000Z"),
      description: "給与",
      amount: 500,
      type: "income",
    });
    await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-05T00:00:00.000Z"),
      description: "家賃",
      amount: 200,
      type: "expense",
    });
    await createTransaction(testPrisma, {
      accountId: checking.id,
      transferToAccountId: savings.id,
      date: new Date("2026-03-10T00:00:00.000Z"),
      description: "口座間移動",
      amount: 100,
      type: "transfer",
    });
    await createTransaction(testPrisma, {
      accountId: savings.id,
      date: new Date("2026-03-12T00:00:00.000Z"),
      description: "旅行",
      amount: 50,
      type: "expense",
    });
    await createTransaction(testPrisma, {
      accountId: savings.id,
      date: new Date("2026-03-15T00:00:00.000Z"),
      description: "ボーナス",
      amount: 200,
      type: "income",
    });

    const response = await client.get(
      "/api/transactions/balance-history?startDate=2026-03-01&endDate=2026-03-12",
    );
    const body = await parseJson<{
      points: Array<{ date: string; balance: number; description: string }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.points).toEqual([
      expect.objectContaining({ date: "2026-03-01", balance: 2000, description: "給与" }),
      expect.objectContaining({ date: "2026-03-05", balance: 1800, description: "家賃" }),
      expect.objectContaining({ date: "2026-03-10", balance: 1800, description: "口座間移動" }),
      expect.objectContaining({ date: "2026-03-12", balance: 1750, description: "旅行" }),
    ]);
  });

  it("returns balance history for one-sided transfers", async () => {
    const checking = await createAccount(testPrisma, {
      name: "Checking",
      balance: 1050,
      sortOrder: 1,
    });

    await createTransaction(testPrisma, {
      accountId: null,
      transferToAccountId: checking.id,
      date: new Date("2026-03-01T00:00:00.000Z"),
      description: "外部から入金",
      amount: 100,
      type: "transfer",
    });
    await createTransaction(testPrisma, {
      accountId: checking.id,
      transferToAccountId: null,
      date: new Date("2026-03-02T00:00:00.000Z"),
      description: "外部へ出金",
      amount: 50,
      type: "transfer",
    });

    const totalResponse = await client.get(
      "/api/transactions/balance-history?startDate=2026-03-01&endDate=2026-03-02",
    );
    const accountResponse = await client.get(
      `/api/transactions/balance-history?accountId=${checking.id}&startDate=2026-03-01&endDate=2026-03-02`,
    );
    const totalBody = await parseJson<{
      points: Array<{ date: string; balance: number; description: string }>;
    }>(totalResponse);
    const accountBody = await parseJson<{
      points: Array<{ date: string; balance: number; description: string }>;
    }>(accountResponse);

    expect(totalResponse.status).toBe(200);
    expect(accountResponse.status).toBe(200);
    expect(totalBody.points).toEqual([
      expect.objectContaining({ date: "2026-03-01", balance: 1100, description: "外部から入金" }),
      expect.objectContaining({ date: "2026-03-02", balance: 1050, description: "外部へ出金" }),
    ]);
    expect(accountBody.points).toEqual(totalBody.points);
  });

  it("returns total balance history converted to JPY for foreign-currency accounts", async () => {
    const jpy = await createAccount(testPrisma, {
      name: "JPY Checking",
      balance: 52000,
      sortOrder: 1,
    });
    const usd = await createAccount(testPrisma, {
      name: "USD Wallet",
      balance: 99000,
      currencyCode: "USD",
      exchangeRateToJpy: 150,
      sortOrder: 2,
    });

    await createTransaction(testPrisma, {
      accountId: usd.id,
      date: new Date("2026-03-01T00:00:00.000Z"),
      description: "USD lunch",
      amount: 1000,
      type: "expense",
    });
    await createTransaction(testPrisma, {
      accountId: jpy.id,
      date: new Date("2026-03-02T00:00:00.000Z"),
      description: "JPY income",
      amount: 2000,
      type: "income",
    });

    const response = await client.get(
      "/api/transactions/balance-history?startDate=2026-03-01&endDate=2026-03-02",
    );
    const body = await parseJson<{
      points: Array<{ date: string; balance: number; balanceJpy: number; currencyCode: string; description: string }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.points).toEqual([
      {
        date: "2026-03-01",
        balance: 198500,
        balanceJpy: 198500,
        currencyCode: "JPY",
        description: "USD lunch",
      },
      {
        date: "2026-03-02",
        balance: 200500,
        balanceJpy: 200500,
        currencyCode: "JPY",
        description: "JPY income",
      },
    ]);
  });

  it("applies account balance offsets to balance history by default", async () => {
    const checking = await createAccount(testPrisma, {
      name: "Checking",
      balance: 1300,
      balanceOffset: 200,
      sortOrder: 1,
    });

    await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-01T00:00:00.000Z"),
      description: "給与",
      amount: 500,
      type: "income",
    });
    await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-05T00:00:00.000Z"),
      description: "家賃",
      amount: 200,
      type: "expense",
    });

    const response = await client.get(
      `/api/transactions/balance-history?accountId=${checking.id}&startDate=2026-03-01&endDate=2026-03-05`,
    );
    const body = await parseJson<{
      points: Array<{ date: string; balance: number; description: string }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.points).toEqual([
      expect.objectContaining({ date: "2026-03-01", balance: 1300, description: "給与" }),
      expect.objectContaining({ date: "2026-03-05", balance: 1100, description: "家賃" }),
    ]);
  });

  it("can disable account balance offsets for balance history", async () => {
    const checking = await createAccount(testPrisma, {
      name: "Checking",
      balance: 1300,
      balanceOffset: 200,
      sortOrder: 1,
    });

    await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-01T00:00:00.000Z"),
      description: "給与",
      amount: 500,
      type: "income",
    });
    await createTransaction(testPrisma, {
      accountId: checking.id,
      date: new Date("2026-03-05T00:00:00.000Z"),
      description: "家賃",
      amount: 200,
      type: "expense",
    });

    const response = await client.get(
      `/api/transactions/balance-history?accountId=${checking.id}&startDate=2026-03-01&endDate=2026-03-05&applyOffset=false`,
    );
    const body = await parseJson<{
      points: Array<{ date: string; balance: number; description: string }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.points).toEqual([
      expect.objectContaining({ date: "2026-03-01", balance: 1500, description: "給与" }),
      expect.objectContaining({ date: "2026-03-05", balance: 1300, description: "家賃" }),
    ]);
  });

  it("rejects invalid balance history queries", async () => {
    const invalidDate = await client.get("/api/transactions/balance-history?startDate=2026-02-30");
    const invalidRange = await client.get(
      "/api/transactions/balance-history?startDate=2026-03-02&endDate=2026-03-01",
    );

    expect(invalidDate.status).toBe(400);
    expect(await parseJson(invalidDate)).toEqual({
      error: "Validation failed",
      details: {
        formErrors: [],
        fieldErrors: {
          startDate: ["startDate must be YYYY-MM-DD"],
        },
      },
    });

    expect(invalidRange.status).toBe(400);
    expect(await parseJson(invalidRange)).toEqual({
      error: "Validation failed",
      details: {
        formErrors: [],
        fieldErrors: {
          startDate: ["startDate must be less than or equal to endDate"],
        },
      },
    });
  });

  it("creates income transactions and increments the account balance", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 1000,
      sortOrder: 1,
    });

    const response = await client.post("/api/transactions", {
      accountId: account.id,
      date: "2026-03-14",
      type: "income",
      description: "Salary",
      amount: 500,
    });

    expect(response.status).toBe(201);

    const updated = await testPrisma.orm.public.Account.where({ id: account.id }).firstOrThrow();
    expect(updated.balance).toBe(1500);
  });

  it("creates expense transactions and decrements the account balance", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 1000,
      sortOrder: 1,
    });

    const response = await client.post("/api/transactions", {
      accountId: account.id,
      date: "2026-03-14",
      type: "expense",
      description: "Rent",
      amount: 400,
    });

    expect(response.status).toBe(201);

    const updated = await testPrisma.orm.public.Account.where({ id: account.id }).firstOrThrow();
    expect(updated.balance).toBe(600);
  });

  it("creates transfer transactions and moves money between accounts", async () => {
    const source = await createAccount(testPrisma, {
      name: "Source",
      balance: 1000,
      sortOrder: 1,
    });
    const destination = await createAccount(testPrisma, {
      name: "Destination",
      balance: 300,
      sortOrder: 2,
    });

    const response = await client.post("/api/transactions", {
      accountId: source.id,
      transferToAccountId: destination.id,
      date: "2026-03-14",
      type: "transfer",
      description: "Move funds",
      amount: 250,
    });

    expect(response.status).toBe(201);

    const [updatedSource, updatedDestination] = await Promise.all([
      testPrisma.orm.public.Account.where({ id: source.id }).firstOrThrow(),
      testPrisma.orm.public.Account.where({ id: destination.id }).firstOrThrow(),
    ]);
    expect(updatedSource.balance).toBe(750);
    expect(updatedDestination.balance).toBe(550);
  });

  it("creates transfers without a source account and increments only the destination balance", async () => {
    const destination = await createAccount(testPrisma, {
      name: "Destination",
      balance: 300,
      sortOrder: 1,
    });

    const response = await client.post("/api/transactions", {
      transferToAccountId: destination.id,
      date: "2026-03-14",
      type: "transfer",
      description: "External deposit",
      amount: 250,
    });
    const body = await parseJson<{ accountId: string | null; transferToAccountId: string | null }>(response);

    expect(response.status).toBe(201);
    expect(body).toMatchObject({
      accountId: null,
      transferToAccountId: destination.id,
    });

    const updatedDestination = await testPrisma.orm.public.Account.where({
      id: destination.id,
    }).firstOrThrow();
    expect(updatedDestination.balance).toBe(550);
  });

  it("creates transfers without a destination account and decrements only the source balance", async () => {
    const source = await createAccount(testPrisma, {
      name: "Source",
      balance: 1000,
      sortOrder: 1,
    });

    const response = await client.post("/api/transactions", {
      accountId: source.id,
      date: "2026-03-14",
      type: "transfer",
      description: "External withdrawal",
      amount: 250,
    });
    const body = await parseJson<{ accountId: string | null; transferToAccountId: string | null }>(response);

    expect(response.status).toBe(201);
    expect(body).toMatchObject({
      accountId: source.id,
      transferToAccountId: null,
    });

    const updatedSource = await testPrisma.orm.public.Account.where({ id: source.id }).firstOrThrow();
    expect(updatedSource.balance).toBe(750);
  });

  it("rejects cross-currency transfers without changing balances", async () => {
    const source = await createAccount(testPrisma, {
      name: "JPY Source",
      balance: 1000,
      sortOrder: 1,
    });
    const destination = await createAccount(testPrisma, {
      name: "USD Destination",
      balance: 30000,
      currencyCode: "USD",
      exchangeRateToJpy: 150,
      sortOrder: 2,
    });

    const response = await client.post("/api/transactions", {
      accountId: source.id,
      transferToAccountId: destination.id,
      date: "2026-03-14",
      type: "transfer",
      description: "Invalid transfer",
      amount: 250,
    });

    expect(response.status).toBe(400);
    expect(await parseJson(response)).toEqual({
      error: "Cross-currency transfers are not supported",
    });

    const [updatedSource, updatedDestination] = await Promise.all([
      testPrisma.orm.public.Account.where({ id: source.id }).firstOrThrow(),
      testPrisma.orm.public.Account.where({ id: destination.id }).firstOrThrow(),
    ]);
    expect(updatedSource.balance).toBe(1000);
    expect(updatedDestination.balance).toBe(30000);
  });

  it("rejects transfers without either source or destination account", async () => {
    const response = await client.post("/api/transactions", {
      date: "2026-03-14",
      type: "transfer",
      description: "Invalid transfer",
      amount: 100,
    });

    expect(response.status).toBe(400);
    expect(await parseJson(response)).toEqual({
      error: "accountId or transferToAccountId is required for transfer",
    });
  });

  it("rejects creating and updating regular transactions as adjustments", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 1000,
      sortOrder: 1,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Lunch",
      amount: 200,
      type: "expense",
    });

    const createResponse = await client.post("/api/transactions", {
      accountId: account.id,
      date: "2026-03-14",
      type: "adjustment",
      description: "Manual adjustment",
      amount: 100,
    });
    const updateResponse = await client.put(`/api/transactions/${existing.id}`, {
      accountId: account.id,
      date: "2026-03-14",
      type: "adjustment",
      description: "Manual adjustment",
      amount: 100,
    });
    const adjustments = await testPrisma.orm.public.Transaction.where({
      type: "adjustment",
      deletedAt: null,
    }).all();

    expect(createResponse.status).toBe(400);
    expect(updateResponse.status).toBe(400);
    expect(adjustments).toHaveLength(0);
  });

  it("updates an expense transaction and recalculates the account balance", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 800,
      sortOrder: 1,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Lunch",
      amount: 200,
      type: "expense",
      forecastEventId: "forecast-1",
    });

    const response = await client.put(`/api/transactions/${existing.id}`, {
      accountId: account.id,
      date: "2026-03-15",
      type: "expense",
      description: "Dinner",
      amount: 350,
    });
    const body = await parseJson<{
      description: string;
      amount: number;
      forecastEventId: string | null;
    }>(response);

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      description: "Dinner",
      amount: 350,
      forecastEventId: "forecast-1",
    });

    const updated = await testPrisma.orm.public.Account.where({ id: account.id }).firstOrThrow();
    expect(updated.balance).toBe(650);
  });

  it("moves an expense transaction to a different account", async () => {
    const source = await createAccount(testPrisma, {
      name: "Source",
      balance: 900,
      sortOrder: 1,
    });
    const destination = await createAccount(testPrisma, {
      name: "Destination",
      balance: 500,
      sortOrder: 2,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: source.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Groceries",
      amount: 100,
      type: "expense",
    });

    const response = await client.put(`/api/transactions/${existing.id}`, {
      accountId: destination.id,
      date: "2026-03-14",
      type: "expense",
      description: "Groceries",
      amount: 100,
    });

    expect(response.status).toBe(200);

    const [updatedSource, updatedDestination] = await Promise.all([
      testPrisma.orm.public.Account.where({ id: source.id }).firstOrThrow(),
      testPrisma.orm.public.Account.where({ id: destination.id }).firstOrThrow(),
    ]);
    expect(updatedSource.balance).toBe(1000);
    expect(updatedDestination.balance).toBe(400);
  });

  it("changes a transaction from income to expense and flips the balance effect", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 1300,
      sortOrder: 1,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Bonus",
      amount: 300,
      type: "income",
    });

    const response = await client.put(`/api/transactions/${existing.id}`, {
      accountId: account.id,
      date: "2026-03-14",
      type: "expense",
      description: "Bonus correction",
      amount: 300,
    });

    expect(response.status).toBe(200);

    const updated = await testPrisma.orm.public.Account.where({ id: account.id }).firstOrThrow();
    expect(updated.balance).toBe(700);
  });

  it("updates a transfer destination and recalculates both destination balances", async () => {
    const source = await createAccount(testPrisma, {
      name: "Source",
      balance: 700,
      sortOrder: 1,
    });
    const firstDestination = await createAccount(testPrisma, {
      name: "Destination A",
      balance: 500,
      sortOrder: 2,
    });
    const secondDestination = await createAccount(testPrisma, {
      name: "Destination B",
      balance: 400,
      sortOrder: 3,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: source.id,
      transferToAccountId: firstDestination.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Move funds",
      amount: 300,
      type: "transfer",
    });

    const response = await client.put(`/api/transactions/${existing.id}`, {
      accountId: source.id,
      transferToAccountId: secondDestination.id,
      date: "2026-03-14",
      type: "transfer",
      description: "Move funds",
      amount: 300,
    });

    expect(response.status).toBe(200);

    const [updatedSource, updatedFirstDestination, updatedSecondDestination] = await Promise.all([
      testPrisma.orm.public.Account.where({ id: source.id }).firstOrThrow(),
      testPrisma.orm.public.Account.where({ id: firstDestination.id }).firstOrThrow(),
      testPrisma.orm.public.Account.where({ id: secondDestination.id }).firstOrThrow(),
    ]);
    expect(updatedSource.balance).toBe(700);
    expect(updatedFirstDestination.balance).toBe(200);
    expect(updatedSecondDestination.balance).toBe(700);
  });

  it("updates a transfer to remove the source account and recalculates balances", async () => {
    const source = await createAccount(testPrisma, {
      name: "Source",
      balance: 700,
      sortOrder: 1,
    });
    const destination = await createAccount(testPrisma, {
      name: "Destination",
      balance: 500,
      sortOrder: 2,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: source.id,
      transferToAccountId: destination.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Move funds",
      amount: 300,
      type: "transfer",
    });

    const response = await client.put(`/api/transactions/${existing.id}`, {
      transferToAccountId: destination.id,
      date: "2026-03-14",
      type: "transfer",
      description: "External deposit",
      amount: 300,
    });
    const body = await parseJson<{ accountId: string | null; transferToAccountId: string | null }>(response);

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      accountId: null,
      transferToAccountId: destination.id,
    });

    const [updatedSource, updatedDestination] = await Promise.all([
      testPrisma.orm.public.Account.where({ id: source.id }).firstOrThrow(),
      testPrisma.orm.public.Account.where({ id: destination.id }).firstOrThrow(),
    ]);
    expect(updatedSource.balance).toBe(1000);
    expect(updatedDestination.balance).toBe(500);
  });

  it("returns 404 when updating a missing transaction", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 1000,
      sortOrder: 1,
    });

    const response = await client.put("/api/transactions/00000000-0000-0000-0000-000000000000", {
      accountId: account.id,
      date: "2026-03-14",
      type: "expense",
      description: "Missing",
      amount: 100,
    });

    expect(response.status).toBe(404);
    expect(await parseJson(response)).toEqual({
      error: "Transaction not found",
    });
  });

  it("rejects editing adjustment transactions and deletes them by restoring the balance", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 1500,
      sortOrder: 1,
    });
    const adjustment = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Manual adjustment",
      amount: 500,
      type: "adjustment",
    });

    const updateResponse = await client.put(`/api/transactions/${adjustment.id}`, {
      accountId: account.id,
      date: "2026-03-15",
      type: "expense",
      description: "Edited",
      amount: 100,
    });
    const deleteResponse = await client.delete(`/api/transactions/${adjustment.id}`);

    expect(updateResponse.status).toBe(400);
    expect(await parseJson(updateResponse)).toEqual({
      error: "Adjustment transactions cannot be edited",
    });
    expect(deleteResponse.status).toBe(204);

    const [updatedAccount, deletedAdjustment] = await Promise.all([
      testPrisma.orm.public.Account.where({ id: account.id }).firstOrThrow(),
      testPrisma.orm.public.Transaction.where({ id: adjustment.id }).firstOrThrow(),
    ]);
    expect(updatedAccount.balance).toBe(1000);
    expect(deletedAdjustment.deletedAt).not.toBeNull();
  });

  it("deletes an expense transaction and restores the account balance", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 800,
      sortOrder: 1,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Lunch",
      amount: 200,
      type: "expense",
    });

    const response = await client.delete(`/api/transactions/${existing.id}`);

    expect(response.status).toBe(204);

    const [updatedAccount, deletedTransaction] = await Promise.all([
      testPrisma.orm.public.Account.where({ id: account.id }).firstOrThrow(),
      testPrisma.orm.public.Transaction.where({ id: existing.id }).firstOrThrow(),
    ]);
    expect(updatedAccount.balance).toBe(1000);
    expect(deletedTransaction.deletedAt).not.toBeNull();
  });

  it("deletes an income transaction and restores the account balance", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 1200,
      sortOrder: 1,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Bonus",
      amount: 200,
      type: "income",
    });

    const response = await client.delete(`/api/transactions/${existing.id}`);

    expect(response.status).toBe(204);

    const updatedAccount = await testPrisma.orm.public.Account.where({ id: account.id }).firstOrThrow();
    expect(updatedAccount.balance).toBe(1000);
  });

  it("deletes a transfer transaction and restores both account balances", async () => {
    const source = await createAccount(testPrisma, {
      name: "Source",
      balance: 700,
      sortOrder: 1,
    });
    const destination = await createAccount(testPrisma, {
      name: "Destination",
      balance: 800,
      sortOrder: 2,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: source.id,
      transferToAccountId: destination.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Move funds",
      amount: 300,
      type: "transfer",
    });

    const response = await client.delete(`/api/transactions/${existing.id}`);

    expect(response.status).toBe(204);

    const [updatedSource, updatedDestination] = await Promise.all([
      testPrisma.orm.public.Account.where({ id: source.id }).firstOrThrow(),
      testPrisma.orm.public.Account.where({ id: destination.id }).firstOrThrow(),
    ]);
    expect(updatedSource.balance).toBe(1000);
    expect(updatedDestination.balance).toBe(500);
  });

  it("deletes a source-less transfer transaction and restores only the destination balance", async () => {
    const destination = await createAccount(testPrisma, {
      name: "Destination",
      balance: 800,
      sortOrder: 1,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: null,
      transferToAccountId: destination.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "External deposit",
      amount: 300,
      type: "transfer",
    });

    const response = await client.delete(`/api/transactions/${existing.id}`);

    expect(response.status).toBe(204);

    const updatedDestination = await testPrisma.orm.public.Account.where({
      id: destination.id,
    }).firstOrThrow();
    expect(updatedDestination.balance).toBe(500);
  });

  it("hides deleted transactions from the transaction list", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 800,
      sortOrder: 1,
    });
    const deleted = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Deleted expense",
      amount: 200,
      type: "expense",
      deletedAt: new Date("2026-03-15T00:00:00.000Z"),
    });
    const visible = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-16T00:00:00.000Z"),
      description: "Visible expense",
      amount: 100,
      type: "expense",
    });

    const response = await client.get(`/api/transactions?accountId=${account.id}`);
    const body = await parseJson<{
      items: Array<{ id: string }>;
      total: number;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.total).toBe(1);
    expect(body.items.map((item) => item.id)).toEqual([visible.id]);
    expect(body.items.map((item) => item.id)).not.toContain(deleted.id);
  });

  it("hides deleted transactions from balance history", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 1000,
      sortOrder: 1,
    });

    await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-01T00:00:00.000Z"),
      description: "Salary",
      amount: 500,
      type: "income",
    });
    await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-05T00:00:00.000Z"),
      description: "Deleted lunch",
      amount: 200,
      type: "expense",
      deletedAt: new Date("2026-03-06T00:00:00.000Z"),
    });
    await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-10T00:00:00.000Z"),
      description: "Dinner",
      amount: 300,
      type: "expense",
    });

    const response = await client.get(
      `/api/transactions/balance-history?accountId=${account.id}&startDate=2026-03-01&endDate=2026-03-10`,
    );
    const body = await parseJson<{
      points: Array<{ date: string; balance: number; description: string }>;
    }>(response);

    expect(response.status).toBe(200);
    expect(body.points).toEqual([
      expect.objectContaining({ date: "2026-03-01", balance: 1300, description: "Salary" }),
      expect.objectContaining({ date: "2026-03-10", balance: 1000, description: "Dinner" }),
    ]);
  });

  it("rejects deleting forecast-confirmed transactions", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 800,
      sortOrder: 1,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: account.id,
      date: new Date("2026-03-14T00:00:00.000Z"),
      description: "Forecast expense",
      amount: 200,
      type: "expense",
      forecastEventId: "forecast-1",
    });

    const response = await client.delete(`/api/transactions/${existing.id}`);

    expect(response.status).toBe(403);
    expect(await parseJson(response)).toEqual({
      error: "Forecast-confirmed transactions cannot be deleted",
    });

    const [updatedAccount, stored] = await Promise.all([
      testPrisma.orm.public.Account.where({ id: account.id }).firstOrThrow(),
      testPrisma.orm.public.Transaction.where({ id: existing.id }).firstOrThrow(),
    ]);
    expect(updatedAccount.balance).toBe(800);
    expect(stored.deletedAt).toBeNull();
  });

  it("returns 404 when deleting an already deleted transaction", async () => {
    const account = await createAccount(testPrisma, {
      name: "Main",
      balance: 1000,
      sortOrder: 1,
    });
    const existing = await createTransaction(testPrisma, {
      accountId: account.id,
      description: "Deleted",
      amount: 100,
      type: "expense",
      deletedAt: new Date("2026-03-14T00:00:00.000Z"),
    });

    const response = await client.delete(`/api/transactions/${existing.id}`);

    expect(response.status).toBe(404);
    expect(await parseJson(response)).toEqual({
      error: "Transaction not found",
    });
  });

  it("returns 404 when deleting a missing transaction", async () => {
    const response = await client.delete("/api/transactions/00000000-0000-0000-0000-000000000000");

    expect(response.status).toBe(404);
    expect(await parseJson(response)).toEqual({
      error: "Transaction not found",
    });
  });

  it("returns settlement allocation totals for unsettled, partial and fully settled JPY transfers", async () => {
    const from = await createAccount(testPrisma, {
      name: "From",
      balance: 0,
      sortOrder: 1,
    });
    const to = await createAccount(testPrisma, {
      name: "To",
      balance: 0,
      sortOrder: 2,
    });
    const person = await testPrisma.orm.public.Person.create({ name: "Taro", sortOrder: 0 });

    const transfer = await createTransaction(testPrisma, {
      accountId: from.id,
      transferToAccountId: to.id,
      type: "transfer",
      amount: 10000,
    });

    const firstSplit = await testPrisma.orm.public.TransactionSplit.include("shares").create({
      date: "2026-07-25",
      description: "First split",
      amount: 9000,
      method: "amount",
      shares: rows =>
        rows.create({
          personId: person.id,
          amount: 4000,
        }),
    });
    const secondSplit = await testPrisma.orm.public.TransactionSplit.include("shares").create({
      date: "2026-07-26",
      description: "Second split",
      amount: 11000,
      method: "amount",
      shares: rows =>
        rows.create({
          personId: person.id,
          amount: 6000,
        }),
    });

    const assertTransfer = async (expected: {
      settlementLinked: boolean;
      settlementAllocatedAmount: number;
      settlementRemainingAmount: number;
    }) => {
      const response = await client.get(`/api/transactions?type=transfer&limit=1`);
      const body = await parseJson<{
        items: Array<{
          id: string;
          settlementLinked: boolean;
          settlementAllocatedAmount: number;
          settlementRemainingAmount: number;
        }>;
      }>(response);

      expect(response.status).toBe(200);
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject(expected);
    };

    await assertTransfer({
      settlementLinked: false,
      settlementAllocatedAmount: 0,
      settlementRemainingAmount: 10000,
    });

    await testPrisma.orm.public.Settlement.create({
      kind: "transaction",
      personId: person.id,
      transactionId: transfer.id,
      date: transfer.date,
      allocations: rows =>
        rows.create({
          shareId: firstSplit.shares[0].id,
          amount: 4000,
        }),
    });

    await assertTransfer({
      settlementLinked: true,
      settlementAllocatedAmount: 4000,
      settlementRemainingAmount: 6000,
    });

    await testPrisma.orm.public.Settlement.create({
      kind: "transaction",
      personId: person.id,
      transactionId: transfer.id,
      date: transfer.date,
      allocations: rows =>
        rows.create({
          shareId: secondSplit.shares[0].id,
          amount: 6000,
        }),
    });

    await assertTransfer({
      settlementLinked: true,
      settlementAllocatedAmount: 10000,
      settlementRemainingAmount: 0,
    });
  });
});

it("bounds multi-year history without truncating transactions or changing closing balances", async () => {
  const count = 5000;
  const account = await createAccount(testPrisma, { name: "Long history", balance: count });
  const epoch = Date.UTC(2000, 0, 1);
  await testPrisma.orm.public.Transaction.createAndCount(
    Array.from({ length: count }, (_, i) => ({
      accountId: account.id,
      type: "income" as const,
      amount: 1,
      description: `Entry ${i}`,
      date: new Date(epoch + i * 86400000).toISOString().slice(0, 10),
    })),
  );
  const end = new Date(epoch + (count - 1) * 86400000).toISOString().slice(0, 10);
  const response = await client.get(
    `/api/transactions/balance-history?accountId=${account.id}&endDate=${end}`,
  );
  expect(response.status).toBe(200);
  const body = await parseJson<{ bucketDays: number; points: Array<{ date: string; balance: number }> }>(
    response,
  );
  expect(body.bucketDays).toBe(3);
  expect(body.points.length).toBeLessThanOrEqual(2048);
  expect(body.points.at(-1)).toMatchObject({ date: end, balance: count });
  for (const point of body.points) {
    expect(point.balance).toBe((Date.parse(point.date) - epoch) / 86400000 + 1);
  }
});

it("aggregates a busy day and reverses all later transactions with per-entry currency rounding", async () => {
  const account = await createAccount(testPrisma, {
    name: "USD",
    currencyCode: "USD",
    exchangeRateToJpy: 150,
    balance: 4000,
  });
  await testPrisma.orm.public.Transaction.createAndCount(
    Array.from({ length: 4000 }, (_, i) => ({
      accountId: account.id,
      type: "income" as const,
      amount: 1,
      description: "Cent",
      date: i < 3000 ? "2026-01-01" : "2026-02-01",
    })),
  );
  const response = await client.get("/api/transactions/balance-history?endDate=2026-01-01");
  expect(response.status).toBe(200);
  const body = await parseJson<{ points: Array<{ balance: number; description: string }> }>(response);
  expect(body.points).toEqual([
    expect.objectContaining({ balance: 6000 - 1000 * 2, description: "Cent 他2999件" }),
  ]);
});
