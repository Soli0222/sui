import { DEFAULT_SETTINGS } from "@sui/shared";

import type { PrismaClient } from "./index";

async function seedDefaultSettings(prisma: PrismaClient) {
  await prisma.orm.public.Setting.createAndCount(
    Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({
      key,
      value,
    })),
  );
}

export async function resetDatabase(prisma: PrismaClient) {
  await resetAuth(prisma);
  await resetDatabaseForE2e(prisma);
}

export async function resetDatabaseForE2e(prisma: PrismaClient) {
  await prisma.execute(prisma.raw.sql`TRUNCATE TABLE transactions, settlement_allocations, settlements, split_shares, transaction_splits, people, credit_card_items, credit_card_billings, recurring_items, subscriptions, salary_records, donations, furusato_simulation_inputs, credit_cards, loans, accounts, settings RESTART IDENTITY CASCADE`.affectedCount().build());
  await seedDefaultSettings(prisma);
}

export async function resetAuth(prisma: PrismaClient) {
  await prisma.execute(prisma.raw.sql`TRUNCATE TABLE auth_sessions, api_tokens RESTART IDENTITY CASCADE`.affectedCount().build());
}
