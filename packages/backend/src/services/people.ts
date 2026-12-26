import type { PrismaClient, Shape, Models } from "@sui/db";
import type { Person, PersonSummaryResponse, SettlementListItem, SplitShareItem } from "@sui/shared";
import { ConflictError } from "../lib/http";
import { getShareStatus } from "./splits";

type PersonCreateInput = {
  name: string;
  memo?: string | null;
  sortOrder?: number;
};

type PrismaPerson = import("@sui/db").Person;

type PrismaShare = Shape<Models.public_SplitShare, { "+": "person" | "allocations" | "split" }>;

type PrismaSettlement = Shape<Models.public_Settlement, { "+": "person" | "transaction" | "allocations" }>;

type PersonWithOptionalShares = PrismaPerson & { shares?: PrismaShare[] };

export async function listPeople(
  prisma: PrismaClient,
  { includeDeleted = false }: { includeDeleted?: boolean } = {},
): Promise<Person[]> {
  const people = await prisma.orm.public.Person.with(q => !includeDeleted && q.where({ deletedAt: null }))
    .orderBy([row => row.sortOrder.asc(), row => row.createdAt.asc()])
    .include("shares", rows => rows.include("person").include("allocations").include("split"))
    .all();
  return people.map((person) => serializePerson(person));
}

export async function createPerson(prisma: PrismaClient, input: PersonCreateInput): Promise<Person> {
  const person = await prisma.orm.public.Person.create({
    name: input.name,
    memo: input.memo ?? null,
    sortOrder: input.sortOrder ?? 0,
  });
  return serializePerson(person);
}

export async function updatePerson(
  prisma: PrismaClient,
  id: string,
  input: PersonCreateInput,
): Promise<Person | null> {
  const existing = await prisma.orm.public.Person.where({ id, deletedAt: null }).first();
  if (!existing) {
    return null;
  }

  const person = await prisma.orm.public.Person.where({ id }).updateFirst({
    name: input.name,
    memo: input.memo ?? null,
    sortOrder: input.sortOrder ?? 0,
  });
  return person ? serializePerson(person) : null;
}

export async function deletePerson(prisma: PrismaClient, id: string): Promise<Person | null> {
  const existing = await prisma.orm.public.Person.where({ id, deletedAt: null })
    .include("shares", rows => rows.include("allocations"))
    .first();
  if (!existing) {
    return null;
  }

  const outstanding = calculateOutstandingForShares(existing.shares);
  if (outstanding > 0) {
    throw new ConflictError("Cannot delete person with outstanding balance");
  }

  const person = await prisma.orm.public.Person.where({ id }).updateFirst({ deletedAt: new Date() });
  return person ? serializePerson(person) : null;
}

export async function getPersonSummary(prisma: PrismaClient, id: string): Promise<PersonSummaryResponse | null> {
  const person = await prisma.orm.public.Person.where({ id })
    .include("shares", rows =>
      rows
        .orderBy(row => row.split.date.asc())
        .include("person")
        .include("allocations")
        .include("split"),
    )
    .include("settlements", rows =>
      rows
        .orderBy(row => row.date.desc())
        .include("person")
        .include("allocations")
        .include("transaction"),
    )
    .first();
  if (!person) {
    return null;
  }

  return {
    person: serializePerson(person),
    outstandingAmount: { JPY: calculateOutstandingForShares(person.shares) },
    shares: (person.shares).map(buildSplitShareItem),
    settlements: person.settlements.map((settlement) =>
      buildSettlementListItem(settlement),
    ),
  };
}

function calculateOutstandingForShares(
  shares: Array<{ amount: number; allocations: Array<{ amount: number }> }>,
): number {
  return shares.reduce((sum, share) => {
    const settled = share.allocations.reduce((s, allocation) => s + allocation.amount, 0);
    return sum + Math.max(0, share.amount - settled);
  }, 0);
}

function serializePerson(person: PersonWithOptionalShares): Person {
  const outstanding = person.shares ? calculateOutstandingForShares(person.shares) : 0;
  return {
    id: person.id,
    name: person.name,
    memo: person.memo,
    sortOrder: person.sortOrder,
    outstandingAmount: { JPY: outstanding },
    deletedAt: person.deletedAt?.toISOString() ?? null,
    createdAt: person.createdAt.toISOString(),
    updatedAt: person.updatedAt.toISOString(),
  };
}

function buildSplitShareItem(share: PrismaShare): SplitShareItem {
  const settledAmount = share.allocations.reduce((sum, allocation) => sum + allocation.amount, 0);
  return {
    id: share.id,
    splitId: share.splitId,
    splitDescription: share.split.description,
    splitDate: share.split.date,
    personId: share.personId,
    personName: share.person.name,
    ratio: share.ratio,
    amount: share.amount,
    settledAmount,
    remainingAmount: Math.max(0, share.amount - settledAmount),
    status: getShareStatus(share),
  };
}

function buildSettlementListItem(settlement: PrismaSettlement): SettlementListItem {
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
