import postgres, { type PostgresTransactionContext } from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import type { Contract } from "../prisma/contract.d";
import contractJson from "../prisma/contract.json" with { type: "json" };

const contract = contractFromJson<Contract>(contractJson);

export function createPrismaClient({ databaseUrl = process.env.DATABASE_URL }: { databaseUrl?: string } = {}) {
  return postgres({ contract, url: databaseUrl });
}

export type PrismaClient = ReturnType<typeof createPrismaClient>;
export type TransactionClient = PostgresTransactionContext<Contract>;
