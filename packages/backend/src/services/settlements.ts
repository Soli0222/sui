import type { PrismaClient, Shape, Models } from "@sui/db";
import type { CreateSettlementPayload, SettlementListItem, SettlementsResponse } from "@sui/shared";
import { BadRequestError, NotFoundError } from "../lib/http";
import { isDateString } from "../lib/dates";

export async function createSettlement(
  prisma: PrismaClient,
  input: CreateSettlementPayload,
): Promise<SettlementListItem> {
  return prisma.transaction(async (tx) => {
    const person = await tx.orm.public.Person.where({ id: input.personId, deletedAt: null }).first();
    if (!person) {
      throw new BadRequestError("Person not found");
    }

    if (input.allocations.length === 0) {
      throw new BadRequestError("At least one allocation is required");
    }

    const shareIds = input.allocations.map((allocation) => allocation.shareId);
    const uniqueShareIds = new Set(shareIds);
    if (uniqueShareIds.size !== shareIds.length) {
      throw new BadRequestError("Duplicate share in allocations");
    }

    const shares = await tx.orm.public.SplitShare.where(row => row.id.in(shareIds))
      .include("person")
      .include("split")
      .include("allocations")
      .all();
    if (shares.length !== shareIds.length) {
      throw new BadRequestError("One or more shares not found");
    }

    for (const share of shares) {
      if (share.personId !== input.personId) {
        throw new BadRequestError("Share does not belong to the specified person");
      }
    }

    let transactionDate: string;

    if (input.kind === "transaction") {
      if (!input.transactionId) {
        throw new BadRequestError("transactionId is required for transaction settlement");
      }
      const transaction = await tx.orm.public.Transaction.where({ id: input.transactionId })
        .include("account")
        .include("transferToAccount")
        .first();
      if (!transaction || transaction.deletedAt) {
        throw new BadRequestError("Transaction not found");
      }
      if (transaction.type !== "transfer") {
        throw new BadRequestError("Settlement can only be linked to transfer transactions");
      }
      const transactionCurrency = transaction.account?.currencyCode ?? transaction.transferToAccount?.currencyCode;
      if (transactionCurrency !== "JPY") {
        throw new BadRequestError("Settlement can only be linked to JPY transfer transactions");
      }

      transactionDate = transaction.date;

      const settlements = await tx.orm.public.Settlement.where({ transactionId: input.transactionId })
        .include("allocations", rows => rows.select("amount"))
        .all();
      const existingAmount = settlements.flatMap(row => row.allocations)
        .reduce((sum, allocation) => sum + allocation.amount, 0);
      const newAmount = input.allocations.reduce((sum, allocation) => sum + allocation.amount, 0);
      if (existingAmount + newAmount > transaction.amount) {
        throw new BadRequestError("Settlement allocations exceed transaction amount");
      }
    } else {
      if (!input.date || !isDateString(input.date)) {
        throw new BadRequestError("date is required for offset settlement");
      }
      transactionDate = input.date;
    }

    for (const allocation of input.allocations) {
      const share = shares.find((s) => s.id === allocation.shareId);
      if (!share) {
        throw new BadRequestError("Share not found");
      }
      const settled = share.allocations.reduce((sum, a) => sum + a.amount, 0);
      if (allocation.amount <= 0) {
        throw new BadRequestError("Allocation amount must be positive");
      }
      if (settled + allocation.amount > share.amount) {
        throw new BadRequestError("Allocation exceeds remaining share amount");
      }
    }

    const settlement = await tx.orm.public.Settlement.include("person")
      .include("transaction")
      .include("allocations")
      .create({
        kind: input.kind,
        personId: input.personId,
        transactionId: input.transactionId ?? null,
        date: transactionDate,
        note: input.note ?? null,
        allocations: rows =>
          rows.create(
            input.allocations.map(allocation => ({
              shareId: allocation.shareId,
              amount: allocation.amount,
            })),
          ),
      });

    return buildSettlementListItem(settlement);
  });
}

export async function deleteSettlement(prisma: PrismaClient, id: string): Promise<void> {
  return prisma.transaction(async (tx) => {
    const settlement = await tx.orm.public.Settlement.where({ id }).first();
    if (!settlement) {
      throw new NotFoundError("Settlement not found");
    }
    await tx.orm.public.Settlement.where({ id }).deleteFirst();
  });
}

export async function listSettlements(
  prisma: PrismaClient,
  filters: { personId?: string; transactionId?: string } = {},
): Promise<SettlementsResponse> {
  const { personId, transactionId } = filters;
  const settlements = await prisma.orm.public.Settlement.with(q => personId && q.where({ personId }))
    .with(q => transactionId && q.where({ transactionId }))
    .orderBy(row => row.date.desc())
    .include("person")
    .include("transaction")
    .include("allocations")
    .all();

  return settlements.map((settlement) => buildSettlementListItem(settlement));
}

export async function getSettlement(prisma: PrismaClient, id: string): Promise<SettlementListItem | null> {
  const settlement = await prisma.orm.public.Settlement.where({ id })
    .include("person")
    .include("transaction")
    .include("allocations")
    .first();
  if (!settlement) {
    return null;
  }
  return buildSettlementListItem(settlement);
}

function buildSettlementListItem(
  settlement: Shape<Models.public_Settlement, { "+": "person" | "transaction" | "allocations" }>,
): SettlementListItem {
  return {
    id: settlement.id,
    kind: settlement.kind,
    personId: settlement.personId,
    personName: settlement.person.name,
    transactionId: settlement.transactionId,
    transactionDescription: settlement.transaction?.description ?? null,
    date: settlement.date,
    note: settlement.note,
    createdAt: settlement.createdAt.toISOString(),
    allocations: settlement.allocations.map((allocation) => ({
      id: allocation.id,
      settlementId: allocation.settlementId,
      shareId: allocation.shareId,
      amount: allocation.amount,
    })),
  };
}
