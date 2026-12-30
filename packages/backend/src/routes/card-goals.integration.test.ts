import type { CardGoalWithProgress, CardMonthlyReviewResponse, CardMonthlyUsageSaveResponse, DataExportResponse } from "@sui/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestClient, parseJson } from "../test-helpers/app";
import { createAccount, createCreditCard } from "../test-helpers/fixtures";
import { testPrisma } from "../test-helpers/db";

const client = createTestClient();
const payload = (creditCardId: string) => ({
  creditCardId, name: "年間利用特典", kind: "benefit",
  periodStart: "2026-01-01", periodEnd: "2026-12-31",
  tiers: [{ threshold: 1000000, reward: "年間特典" }],
});

async function seedGoal() {
  const account = await createAccount(testPrisma, { name: "引落口座", balance: 0 });
  const card = await createCreditCard(testPrisma, { name: "カード", accountId: account.id });
  const response = await client.post("/api/card-goals", payload(card.id));
  expect(response.status).toBe(201);
  return { card, goal: await parseJson<CardGoalWithProgress>(response) };
}

describe("card goals routes", () => {
  beforeEach(() => vi.setSystemTime(new Date("2026-07-10T03:00:00Z")));

  it("creates, replaces tiers, appends corrections and deletes without changing balances", async () => {
    const { card, goal } = await seedGoal();
    expect(goal.progress.state).toBe("unrecorded");
    const path = `/api/card-goals/${goal.id}`;
    expect((await client.put(path, { ...payload(card.id), tiers: [{ threshold: 900000, reward: "変更特典" }] })).status).toBe(200);
    for (const [amount, asOf] of [[1000000, "2026-06-30"], [800000, "2026-06-30"], [1100000, "2026-06-01"]] as const) {
      expect((await client.post(`${path}/amounts`, { status: "provisional", amount, asOf })).status).toBe(201);
    }
    let updated = await parseJson<CardGoalWithProgress>(await client.get(path));
    expect(updated.amounts).toHaveLength(3);
    expect(updated.progress.baseAmount).toBe(800000);
    expect(updated.progress.nextThreshold?.remaining).toBe(100000);
    expect((await client.post(`${path}/amounts`, { status: "confirmed", amount: 900000, asOf: "2026-06-30", confirmedOn: "2026-07-05" })).status).toBe(201);
    updated = await parseJson<CardGoalWithProgress>(await client.get(path));
    expect(updated.progress.state).toBe("complete");
    const confirmedId = updated.amounts.find(a => a.status === "confirmed")!.id;
    expect((await client.delete(`${path}/amounts/${confirmedId}`)).status).toBe(200);
    expect((await client.put(path, { ...payload(card.id), periodStart: "2026-07-01" })).status).toBe(400);
    expect((await client.delete(path)).status).toBe(204);
    expect((await client.get(path)).status).toBe(404);
    expect(await parseJson(await client.get("/api/card-goals"))).toEqual([]);
    expect(await testPrisma.orm.public.CreditCardGoalAmount.where({ goalId: goal.id }).all()).toHaveLength(3);
  });

  it("rejects invalid domain inputs and future dates", async () => {
    const { card, goal } = await seedGoal();
    for (const change of [
      { periodEnd: "2025-12-31" },
      { tiers: [{ threshold: 2147483648, reward: "x" }] },
      { tiers: [{ threshold: 1, reward: "x" }, { threshold: 1, reward: "y" }] },
      { kind: "budget", tiers: [{ threshold: 1, reward: "x" }, { threshold: 2, reward: "y" }] },
      { tierMode: "step", tiers: [], stepAmount: 2147483647, stepMaxCount: 2 },
    ]) expect((await client.post("/api/card-goals", { ...payload(card.id), ...change })).status).toBe(400);
    for (const amount of [
      { status: "confirmed", amount: 1, asOf: "2026-06-30" },
      { status: "provisional", amount: 1, asOf: "2026-06-30", confirmedOn: "2026-07-01" },
      { status: "confirmed", amount: 1, asOf: "2026-06-30", confirmedOn: "2026-06-29" },
      { status: "confirmed", amount: 1, asOf: "2026-06-30", confirmedOn: "2026-07-11" },
      { status: "provisional", amount: -1, asOf: "2026-06-30" },
      { status: "provisional", amount: 1, asOf: "2025-12-31" },
      { status: "provisional", amount: 1, asOf: "2026-07-11" },
    ]) expect((await client.post(`/api/card-goals/${goal.id}/amounts`, amount)).status).toBe(400);
  });

  it("keeps monthly usage independent, allows negative net and rejects rollback", async () => {
    const { card, goal } = await seedGoal();
    const path = `/api/credit-cards/${card.id}/monthly-usages/2026-06`;
    const save = async (amount: number, asOf: string) => parseJson<CardMonthlyUsageSaveResponse>(
      await client.put(`${path}/provisional`, { amount, asOf }),
    );
    expect((await save(20000, "2026-06-30")).applied).toBe(true);
    expect(await save(99999, "2026-06-29")).toMatchObject({ applied: false, usage: { amount: 20000 } });
    expect(await save(-100, "2026-06-30")).toMatchObject({ applied: true, usage: { amount: -100 } });
    expect((await client.put(`${path}/confirmed`, { amount: 0, asOf: "2026-06-30", confirmedOn: "2026-07-05" })).status).toBe(200);
    const review = await parseJson<CardMonthlyReviewResponse>(await client.get("/api/card-goals/monthly-review?month=2026-06"));
    expect(review.cards[0]?.usage.displayed).toMatchObject({ status: "confirmed", amount: 0 });
    expect((await parseJson<CardGoalWithProgress>(await client.get(`/api/card-goals/${goal.id}`))).progress.baseAmount).toBeNull();
    expect((await client.delete(`${path}/confirmed`)).status).toBe(204);
    expect((await client.put(`${path}/provisional`, { amount: 1, asOf: "2026-05-31" })).status).toBe(400);
    expect((await client.get("/api/credit-cards/monthly-usages?month=2026-13")).status).toBe(400);
  });

  it("serializes concurrent first saves and cannot roll back a newer basis date", async () => {
    const { card } = await seedGoal();
    const path = `/api/credit-cards/${card.id}/monthly-usages/2026-06/provisional`;
    const results = await Promise.all([
      client.put(path, { amount: 300, asOf: "2026-06-30" }),
      client.put(path, { amount: 100, asOf: "2026-06-01" }),
      client.put(path, { amount: 200, asOf: "2026-06-20" }),
    ]);
    expect(results.map(r => r.status)).toEqual([200, 200, 200]);
    expect(await parseJson(await client.get("/api/credit-cards/monthly-usages?month=2026-06"))).toEqual([
      expect.objectContaining({ amount: 300, asOf: "2026-06-30" }),
    ]);
  });

  it("reviews month-end basis dates, includes cards without goals and simulates without writes", async () => {
    const { card, goal } = await seedGoal();
    await createCreditCard(testPrisma, { name: "目標なし", accountId: card.accountId! });
    for (const amount of [
      { status: "confirmed", amount: 800000, asOf: "2026-06-30", confirmedOn: "2026-07-05" },
      { status: "provisional", amount: 1000000, asOf: "2026-07-01" },
    ]) await client.post(`/api/card-goals/${goal.id}/amounts`, amount);
    const review = await parseJson<CardMonthlyReviewResponse>(await client.get("/api/card-goals/monthly-review?month=2026-06"));
    expect(review.cards).toHaveLength(2);
    expect(review.cards.find(c => c.creditCardId === card.id)?.goals[0]?.progress.baseAmount).toBe(800000);
    expect(review.cards.every(c => c.usage.displayed === null)).toBe(true);
    const simulated = await client.post("/api/card-goals/simulate", { amount: 1000, date: "2026-07-10" });
    expect(simulated.status).toBe(200);
    expect(await parseJson(simulated)).toMatchObject({ note: expect.stringContaining("仮定した試算") });
    expect((await parseJson<CardGoalWithProgress>(await client.get(`/api/card-goals/${goal.id}`))).amounts).toHaveLength(2);
    await testPrisma.orm.public.CreditCard.where({ id: card.id }).updateFirst({ deletedAt: new Date() });
    expect((await client.get(`/api/card-goals/${goal.id}`)).status).toBe(404);
    expect(await parseJson(await client.get("/api/card-goals"))).toEqual([]);
  });

  it("round-trips goals and usages and accepts old backups", async () => {
    const { card, goal } = await seedGoal();
    await client.post(`/api/card-goals/${goal.id}/amounts`, { status: "confirmed", amount: 500, asOf: "2026-06-30", confirmedOn: "2026-07-01" });
    await client.put(`/api/credit-cards/${card.id}/monthly-usages/2026-06/provisional`, { amount: -500, asOf: "2026-06-30" });
    const first = await parseJson<DataExportResponse>(await client.get("/api/export"));
    const restored = await client.post("/api/import", { formatVersion: 1, mode: "replace", data: first.data });
    expect(restored.status).toBe(200);
    expect((await parseJson<DataExportResponse>(await client.get("/api/export"))).data).toEqual(first.data);
    const oldData = Object.fromEntries(Object.entries(first.data).filter(([key]) => key !== "creditCardGoals" && key !== "creditCardMonthlyUsages"));
    expect((await client.post("/api/import", { formatVersion: 1, mode: "replace", data: oldData })).status).toBe(200);
    expect(await parseJson(await client.get("/api/card-goals"))).toEqual([]);
  });
});
