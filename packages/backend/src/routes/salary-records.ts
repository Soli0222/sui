import { createPayloadSchema, updatePayloadSchema } from "../schemas/salary-records";
import type { SalaryRecord as DbSalaryRecord } from "@sui/db";
import { Hono } from "hono";
import { z } from "zod";
import { fromDateOnlyString, toDateOnlyString } from "../lib/dates";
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

const earningKeys = [
  "baseSalary",
  "fixedOvertimeAllowance",
  "overtimeAllowance",
  "commutingAllowance",
  "employeeStockIncentivePaid",
  "holidayWorkAllowance",
  "onCallAllowance",
  "remoteWorkAllowance",
  "selectBenefitPayment",
  "otherEarnings",
] as const;

type EarningKey = typeof earningKeys[number];
type EarningBreakdown = Record<EarningKey, number>;

function sumEarnings(record: EarningBreakdown): number {
  return earningKeys.reduce((sum, key) => sum + record[key], 0);
}

function validateEarningBreakdown(record: EarningBreakdown & { grossAmount: number; kind: "salary" | "bonus" }): string | null {
  const earningTotal = sumEarnings(record);
  if (record.kind === "bonus") {
    return earningTotal > 0 ? "Bonus records use grossAmount as the only earning item" : null;
  }
  if (earningTotal > 0 && earningTotal !== record.grossAmount) {
    return "Earnings breakdown total must equal grossAmount";
  }
  return null;
}

function calculateDerivedFields(record: {
  grossAmount: number;
  commutingAllowance: number;
  healthInsurance: number;
  pensionInsurance: number;
  employmentInsurance: number;
  childcareSupportLevy: number;
  incomeTax: number;
  residentTax: number;
  yearEndTaxAdjustment: number;
  employeeStockContribution: number;
  employeeStockIncentive: number;
  dcMatchingContribution: number;
  otherDeductions: number;
}) {
  const socialInsuranceTotal =
    record.healthInsurance +
    record.pensionInsurance +
    record.employmentInsurance +
    record.childcareSupportLevy;
  const deductionTotal =
    socialInsuranceTotal +
    record.incomeTax +
    record.residentTax +
    record.yearEndTaxAdjustment +
    record.employeeStockContribution +
    record.employeeStockIncentive +
    record.dcMatchingContribution +
    record.otherDeductions;
  const netAmount = record.grossAmount - deductionTotal;
  const taxableGrossAmount = record.grossAmount - record.commutingAllowance;
  return { socialInsuranceTotal, taxableGrossAmount, deductionTotal, netAmount };
}

function serializeSalaryRecord(record: DbSalaryRecord) {
  const derived = calculateDerivedFields(record);
  return {
    ...derived,
    id: record.id,
    paidOn: toDateOnlyString(record.paidOn),
    kind: record.kind,
    name: record.name,
    grossAmount: record.grossAmount,
    baseSalary: record.baseSalary,
    fixedOvertimeAllowance: record.fixedOvertimeAllowance,
    overtimeAllowance: record.overtimeAllowance,
    commutingAllowance: record.commutingAllowance,
    employeeStockIncentivePaid: record.employeeStockIncentivePaid,
    holidayWorkAllowance: record.holidayWorkAllowance,
    onCallAllowance: record.onCallAllowance,
    remoteWorkAllowance: record.remoteWorkAllowance,
    selectBenefitPayment: record.selectBenefitPayment,
    otherEarnings: record.otherEarnings,
    healthInsurance: record.healthInsurance,
    pensionInsurance: record.pensionInsurance,
    employmentInsurance: record.employmentInsurance,
    childcareSupportLevy: record.childcareSupportLevy,
    incomeTax: record.incomeTax,
    residentTax: record.residentTax,
    yearEndTaxAdjustment: record.yearEndTaxAdjustment,
    employeeStockContribution: record.employeeStockContribution,
    employeeStockIncentive: record.employeeStockIncentive,
    dcMatchingContribution: record.dcMatchingContribution,
    otherDeductions: record.otherDeductions,
    deletedAt: record.deletedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function buildCreateData(body: z.infer<typeof createPayloadSchema>) {
  return {
    paidOn: fromDateOnlyString(body.paidOn),
    kind: body.kind,
    name: body.name,
    grossAmount: body.grossAmount,
    baseSalary: body.baseSalary,
    fixedOvertimeAllowance: body.fixedOvertimeAllowance,
    overtimeAllowance: body.overtimeAllowance,
    commutingAllowance: body.commutingAllowance,
    employeeStockIncentivePaid: body.employeeStockIncentivePaid,
    holidayWorkAllowance: body.holidayWorkAllowance,
    onCallAllowance: body.onCallAllowance,
    remoteWorkAllowance: body.remoteWorkAllowance,
    selectBenefitPayment: body.selectBenefitPayment,
    otherEarnings: body.otherEarnings,
    healthInsurance: body.healthInsurance,
    pensionInsurance: body.pensionInsurance,
    employmentInsurance: body.employmentInsurance,
    childcareSupportLevy: body.childcareSupportLevy,
    incomeTax: body.incomeTax,
    residentTax: body.residentTax,
    yearEndTaxAdjustment: body.yearEndTaxAdjustment,
    employeeStockContribution: body.employeeStockContribution,
    employeeStockIncentive: body.employeeStockIncentive,
    dcMatchingContribution: body.dcMatchingContribution,
    otherDeductions: body.otherDeductions,
  };
}

function buildUpdateData(body: z.infer<typeof updatePayloadSchema>) {
  const data: Partial<Omit<DbSalaryRecord, "id" | "deletedAt" | "createdAt" | "updatedAt">> = {};

  if (body.paidOn !== undefined) {
    data.paidOn = fromDateOnlyString(body.paidOn);
  }
  if (body.kind !== undefined) {
    data.kind = body.kind;
  }
  if (body.name !== undefined) {
    data.name = body.name;
  }
  if (body.grossAmount !== undefined) {
    data.grossAmount = body.grossAmount;
  }
  if (body.baseSalary !== undefined) {
    data.baseSalary = body.baseSalary;
  }
  if (body.fixedOvertimeAllowance !== undefined) {
    data.fixedOvertimeAllowance = body.fixedOvertimeAllowance;
  }
  if (body.overtimeAllowance !== undefined) {
    data.overtimeAllowance = body.overtimeAllowance;
  }
  if (body.commutingAllowance !== undefined) {
    data.commutingAllowance = body.commutingAllowance;
  }
  if (body.employeeStockIncentivePaid !== undefined) {
    data.employeeStockIncentivePaid = body.employeeStockIncentivePaid;
  }
  if (body.holidayWorkAllowance !== undefined) {
    data.holidayWorkAllowance = body.holidayWorkAllowance;
  }
  if (body.onCallAllowance !== undefined) {
    data.onCallAllowance = body.onCallAllowance;
  }
  if (body.remoteWorkAllowance !== undefined) {
    data.remoteWorkAllowance = body.remoteWorkAllowance;
  }
  if (body.selectBenefitPayment !== undefined) {
    data.selectBenefitPayment = body.selectBenefitPayment;
  }
  if (body.otherEarnings !== undefined) {
    data.otherEarnings = body.otherEarnings;
  }
  if (body.healthInsurance !== undefined) {
    data.healthInsurance = body.healthInsurance;
  }
  if (body.pensionInsurance !== undefined) {
    data.pensionInsurance = body.pensionInsurance;
  }
  if (body.employmentInsurance !== undefined) {
    data.employmentInsurance = body.employmentInsurance;
  }
  if (body.childcareSupportLevy !== undefined) {
    data.childcareSupportLevy = body.childcareSupportLevy;
  }
  if (body.incomeTax !== undefined) {
    data.incomeTax = body.incomeTax;
  }
  if (body.residentTax !== undefined) {
    data.residentTax = body.residentTax;
  }
  if (body.yearEndTaxAdjustment !== undefined) {
    data.yearEndTaxAdjustment = body.yearEndTaxAdjustment;
  }
  if (body.employeeStockContribution !== undefined) {
    data.employeeStockContribution = body.employeeStockContribution;
  }
  if (body.employeeStockIncentive !== undefined) {
    data.employeeStockIncentive = body.employeeStockIncentive;
  }
  if (body.dcMatchingContribution !== undefined) {
    data.dcMatchingContribution = body.dcMatchingContribution;
  }
  if (body.otherDeductions !== undefined) {
    data.otherDeductions = body.otherDeductions;
  }

  return data;
}

export const salaryRecordsRoutes = new Hono()
  .get("/", async (c) => {
    try {
      const year = c.req.query("year");

      const where: { deletedAt: null; paidOn?: { gte: Date; lt: Date } } = { deletedAt: null };

      if (year !== undefined) {
        const yearNumber = parseYearQuery(year);
        if (yearNumber === null) {
          return badRequest(c, "year must be a supported 4-digit year");
        }

        const startDate = `${String(yearNumber).padStart(4, "0")}-01-01`;
        const endDate = `${String(yearNumber + 1).padStart(4, "0")}-01-01`;
        where.paidOn = {
          gte: fromDateOnlyString(startDate),
          lt: fromDateOnlyString(endDate),
        };
      }

      const records = await prisma.salaryRecord.findMany({
        where,
        orderBy: [{ paidOn: "desc" }],
      });

      return c.json(records.map(serializeSalaryRecord));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .get("/:id", async (c) => {
    try {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) {
        return notFound(c, "Salary record not found");
      }
      const record = await prisma.salaryRecord.findFirst({
        where: { id: c.req.param("id"), deletedAt: null },
      });
      if (!record) return notFound(c, "Salary record not found");
      return c.json(serializeSalaryRecord(record));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .post("/", async (c) => {
    try {
      const body = createPayloadSchema.parse(await c.req.json());
      const breakdownError = validateEarningBreakdown(body);
      if (breakdownError) {
        return badRequest(c, breakdownError);
      }
      const record = await prisma.salaryRecord.create({
        data: buildCreateData(body),
      });
      return c.json(serializeSalaryRecord(record), 201);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .patch("/:id", async (c) => {
    try {
      const body = updatePayloadSchema.parse(await c.req.json());

      const existing = await prisma.salaryRecord.findFirst({
        where: { id: c.req.param("id"), deletedAt: null },
      });
      if (!existing) {
        return notFound(c, "Salary record not found");
      }

      const data = buildUpdateData(body);
      const merged = {
        grossAmount: data.grossAmount ?? existing.grossAmount,
        kind: data.kind ?? existing.kind,
        ...Object.fromEntries(earningKeys.map((key) => [key, data[key] ?? existing[key]])),
      } as EarningBreakdown & { grossAmount: number; kind: "salary" | "bonus" };
      const breakdownError = validateEarningBreakdown(merged);
      if (breakdownError) {
        return badRequest(c, breakdownError);
      }

      const record = await prisma.salaryRecord.update({
        where: { id: existing.id },
        data,
      });
      return c.json(serializeSalaryRecord(record));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .delete("/:id", async (c) => {
    try {
      const existing = await prisma.salaryRecord.findFirst({
        where: { id: c.req.param("id"), deletedAt: null },
      });
      if (!existing) {
        return notFound(c, "Salary record not found");
      }

      await prisma.salaryRecord.update({
        where: { id: existing.id },
        data: { deletedAt: new Date() },
      });

      return c.body(null, 204);
    } catch (error) {
      return handleRouteError(c, error);
    }
  });
