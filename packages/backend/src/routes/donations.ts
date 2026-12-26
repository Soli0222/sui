import { createPayloadSchema, updatePayloadSchema } from "../schemas/donations";
import type { Donation as DbDonation } from "@sui/db";
import { Hono } from "hono";
import { z } from "zod";
import { prisma } from "../lib/db";
import { badRequest, handleRouteError, notFound } from "../lib/http";

function parseYearQuery(value: string): number | null {
  if (!/^\d{4}$/.test(value)) {
    return null;
  }
  const year = Number(value);
  if (year < 1 || year > 9998) {
    return null;
  }
  return year;
}

function serializeDonation(record: DbDonation) {
  return {
    id: record.id,
    recipient: record.recipient,
    amount: record.amount,
    memo: record.memo,
    donatedOn: record.donatedOn,
    deletedAt: record.deletedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function buildCreateData(body: z.infer<typeof createPayloadSchema>) {
  return {
    recipient: body.recipient,
    amount: body.amount,
    memo: body.memo,
    donatedOn: body.donatedOn,
  };
}

function buildUpdateData(body: z.infer<typeof updatePayloadSchema>) {
  const data: Partial<Omit<DbDonation, "id" | "deletedAt" | "createdAt" | "updatedAt">> = {};

  if (body.recipient !== undefined) {
    data.recipient = body.recipient;
  }
  if (body.amount !== undefined) {
    data.amount = body.amount;
  }
  if (body.memo !== undefined) {
    data.memo = body.memo;
  }
  if (body.donatedOn !== undefined) {
    data.donatedOn = body.donatedOn;
  }

  return data;
}

export const donationsRoutes = new Hono()
  .get("/", async (c) => {
    try {
      const year = c.req.query("year");

      let query = prisma.orm.public.Donation.where({ deletedAt: null });

      if (year !== undefined) {
        const yearNumber = parseYearQuery(year);
        if (yearNumber === null) {
          return badRequest(c, "year must be a supported 4-digit year");
        }

        const startDate = `${String(yearNumber).padStart(4, "0")}-01-01`;
        const endDate = `${String(yearNumber + 1).padStart(4, "0")}-01-01`;
        query = query.where(row => row.donatedOn.gte(startDate)).where(row => row.donatedOn.lt(endDate));
      }

      const records = await query.orderBy(row => row.donatedOn.desc()).all();

      return c.json(records.map(serializeDonation));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .post("/", async (c) => {
    try {
      const body = createPayloadSchema.parse(await c.req.json());
      const record = await prisma.orm.public.Donation.create(buildCreateData(body));
      return c.json(serializeDonation(record), 201);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .patch("/:id", async (c) => {
    try {
      const body = updatePayloadSchema.parse(await c.req.json());

      const existing = await prisma.orm.public.Donation.where({
        id: c.req.param("id"),
        deletedAt: null,
      }).first();
      if (!existing) {
        return notFound(c, "Donation not found");
      }

      const record = await prisma.orm.public.Donation.where({ id: existing.id }).updateFirst(
        buildUpdateData(body),
      );
      if (!record) return notFound(c, "Donation not found");
      return c.json(serializeDonation(record));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .delete("/:id", async (c) => {
    try {
      const existing = await prisma.orm.public.Donation.where({
        id: c.req.param("id"),
        deletedAt: null,
      }).first();
      if (!existing) {
        return notFound(c, "Donation not found");
      }

      await prisma.orm.public.Donation.where({ id: existing.id }).updateFirst({ deletedAt: new Date() });

      return c.body(null, 204);
    } catch (error) {
      return handleRouteError(c, error);
    }
  });
