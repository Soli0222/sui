import { simulationInputSchema, SUPPORTED_YEAR_MIN, SUPPORTED_YEAR_MAX } from "../schemas/furusato";
import type { FurusatoSimulationInputPayload, FurusatoSimulationResponse } from "@sui/shared";
import { Hono } from "hono";
import { fromDateOnlyString, getJstToday } from "../lib/dates";
import { prisma } from "../lib/db";
import { badRequest, handleRouteError } from "../lib/http";
import { calculateFurusatoSimulation } from "../services/furusato-core";

function parseYear(value: string): number | null {
  if (!/^\d{4}$/.test(value)) {
    return null;
  }
  const parsed = Number(value);
  return parsed >= SUPPORTED_YEAR_MIN && parsed <= SUPPORTED_YEAR_MAX ? parsed : null;
}

function defaultYear(): number {
  return Number(getJstToday().slice(0, 4));
}

function yearRange(year: number) {
  return {
    gte: `${String(year).padStart(4, "0")}-01-01`,
    lt: `${String(year + 1).padStart(4, "0")}-01-01`,
  };
}

function serializeInput(input: FurusatoSimulationInputPayload) {
  return {
    year: input.year,
    expectedBonusGross: input.expectedBonusGross,
    otherIncome: input.otherIncome,
    otherDeductions: input.otherDeductions,
  };
}

export const furusatoRoutes = new Hono()
  .get("/simulation", async (c) => {
    try {
      const yearQuery = c.req.query("year");
      const year = yearQuery === undefined ? defaultYear() : parseYear(yearQuery);
      if (year === null) {
        return badRequest(c, "year must be a supported 4-digit year");
      }

      const range = yearRange(year);
      const [salaryRecords, donations, savedInput] = await Promise.all([
        prisma.orm.public.SalaryRecord.where({ deletedAt: null })
          .where(row => row.paidOn.gte(range.gte))
          .where(row => row.paidOn.lt(range.lt))
          .orderBy([row => row.paidOn.asc(), row => row.createdAt.asc()])
          .all(),
        prisma.orm.public.Donation.where({ deletedAt: null })
          .where(row => row.donatedOn.gte(range.gte))
          .where(row => row.donatedOn.lt(range.lt))
          .orderBy([row => row.donatedOn.asc(), row => row.createdAt.asc()])
          .all(),
        prisma.orm.public.FurusatoSimulationInput.where({ year }).first(),
      ]);

      const input = {
        expectedBonusGross: savedInput?.expectedBonusGross ?? 0,
        otherIncome: savedInput?.otherIncome ?? 0,
        otherDeductions: savedInput?.otherDeductions ?? 0,
      };

      const result: FurusatoSimulationResponse = calculateFurusatoSimulation({
        year,
        salaryRecords: salaryRecords.map(row => ({ ...row, paidOn: fromDateOnlyString(row.paidOn) })),
        donations: donations.map(row => ({ ...row, donatedOn: fromDateOnlyString(row.donatedOn) })),
        input,
        referenceDate: fromDateOnlyString(getJstToday()),
      });
      return c.json(result);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .put("/simulation-input", async (c) => {
    try {
      const body = simulationInputSchema.parse(await c.req.json());
      const saved = await prisma.orm.public.FurusatoSimulationInput.upsert({
        conflictOn: ["year"],
        create: body,
        update: {
          expectedBonusGross: body.expectedBonusGross,
          otherIncome: body.otherIncome,
          otherDeductions: body.otherDeductions,
        },
      });
      return c.json(serializeInput(saved));
    } catch (error) {
      return handleRouteError(c, error);
    }
  });
