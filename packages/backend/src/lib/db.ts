import { PrismaClient, createPrismaClient } from "@sui/db";

declare global {
  var __suiPrisma__: PrismaClient | undefined;
}

export const prisma =
  globalThis.__suiPrisma__ ??
  createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__suiPrisma__ = prisma;
}
