import type { Loan } from "@sui/db";
import { describe, expect, it } from "vitest";
import { buildLoanForecastEvents, buildLoanTransactionSummaries, getLoanSnapshot } from "./loans";

function createLoan(overrides: Partial<Loan> = {}): Loan {
  return {
    id: "loan-1",
    name: "Car Loan",
    totalAmount: 1000,
    startDate: "2026-01-15",
    paymentCount: 3,
    dateShiftPolicy: "none",
    paymentMethod: "account_withdrawal",
    accountId: "account-1",
    deletedAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

describe("getLoanSnapshot", () => {
  it("calculates remaining balance and payments from confirmed transactions", () => {
    const loan = createLoan();

    const snapshot = getLoanSnapshot(loan, [
      { forecastEventId: "loan:loan-1:2026-01", amount: 334 },
      { forecastEventId: "loan:loan-1:2026-02", amount: 333 },
      { forecastEventId: "loan:other-loan:2026-01", amount: 999 },
      { forecastEventId: null, amount: 100 },
    ]);

    expect(snapshot).toEqual({
      remainingBalance: 333,
      remainingPayments: 1,
      nextPaymentAmount: 333,
    });
  });
});

describe("buildLoanForecastEvents", () => {
  it("builds evenly distributed forecast events for unpaid months", () => {
    const loan = createLoan();

    expect(buildLoanForecastEvents(loan, undefined, "2026-01-01", 4)).toEqual([
      {
        id: "loan:loan-1:2026-01",
        date: "2026-01-15",
        amount: 334,
        description: "ローン: Car Loan",
      },
      {
        id: "loan:loan-1:2026-02",
        date: "2026-02-15",
        amount: 333,
        description: "ローン: Car Loan",
      },
      {
        id: "loan:loan-1:2026-03",
        date: "2026-03-15",
        amount: 333,
        description: "ローン: Car Loan",
      },
    ]);
  });

  it("skips already paid months", () => {
    const loan = createLoan();

    expect(
      buildLoanForecastEvents(
        loan,
        buildLoanTransactionSummaries([{ forecastEventId: "loan:loan-1:2026-02", amount: 334 }]).get(loan.id),
        "2026-01-01",
        4,
      ),
    ).toEqual([
      {
        id: "loan:loan-1:2026-01",
        date: "2026-01-15",
        amount: 333,
        description: "ローン: Car Loan",
      },
      {
        id: "loan:loan-1:2026-03",
        date: "2026-03-15",
        amount: 333,
        description: "ローン: Car Loan",
      },
    ]);
  });

  it("starts from the configured future month", () => {
    const loan = createLoan({
      startDate: "2026-03-15",
      paymentCount: 2,
      totalAmount: 500,
    });

    expect(buildLoanForecastEvents(loan, undefined, "2026-01-01", 4)).toEqual([
      {
        id: "loan:loan-1:2026-03",
        date: "2026-03-15",
        amount: 250,
        description: "ローン: Car Loan",
      },
      {
        id: "loan:loan-1:2026-04",
        date: "2026-04-15",
        amount: 250,
        description: "ローン: Car Loan",
      },
    ]);
  });

  it("returns no events when the loan is fully paid", () => {
    const loan = createLoan();

    expect(
      buildLoanForecastEvents(
        loan,
        buildLoanTransactionSummaries([
          { forecastEventId: "loan:loan-1:2026-01", amount: 334 },
          { forecastEventId: "loan:loan-1:2026-02", amount: 333 },
          { forecastEventId: "loan:loan-1:2026-03", amount: 333 },
        ]).get(loan.id),
        "2026-01-01",
        4,
      ),
    ).toEqual([]);
  });

  it("applies ceil rounding while keeping the final event balanced", () => {
    const loan = createLoan({
      totalAmount: 1001,
      paymentCount: 3,
    });

    expect(buildLoanForecastEvents(loan, undefined, "2026-01-01", 4).map((event) => event.amount)).toEqual([
      334,
      334,
      333,
    ]);
  });

  it("does not shift the first payment month", () => {
    const loan = createLoan({
      startDate: "2026-05-03",
      dateShiftPolicy: "next",
      paymentCount: 2,
    });

    expect(buildLoanForecastEvents(loan, undefined, "2026-05-01", 2)).toEqual([
      {
        id: "loan:loan-1:2026-05",
        date: "2026-05-03",
        amount: 500,
        description: "ローン: Car Loan",
      },
      {
        id: "loan:loan-1:2026-06",
        date: "2026-06-03",
        amount: 500,
        description: "ローン: Car Loan",
      },
    ]);
  });

  it("shifts payments after the first month", () => {
    const loan = createLoan({
      startDate: "2026-05-06",
      dateShiftPolicy: "previous",
      paymentCount: 2,
    });

    expect(buildLoanForecastEvents(loan, undefined, "2026-05-01", 2).map((event) => event.date)).toEqual([
      "2026-05-06",
      "2026-06-05",
    ]);
  });

  it("does not build forecast events for credit card installments", () => {
    const loan = createLoan({
      paymentMethod: "credit_card",
      accountId: null,
    });

    expect(buildLoanForecastEvents(loan, undefined, "2026-01-01", 4)).toEqual([]);
  });
});
