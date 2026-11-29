ALTER TABLE "salary_records"
  ADD COLUMN "base_salary" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "fixed_overtime_allowance" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "overtime_allowance" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "commuting_allowance" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "employee_stock_incentive_paid" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "holiday_work_allowance" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "on_call_allowance" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "remote_work_allowance" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "select_benefit_payment" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "other_earnings" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "salary_records"
  ADD CONSTRAINT "salary_records_earnings_match_gross"
  CHECK (
    "base_salary"::bigint + "fixed_overtime_allowance" + "overtime_allowance" + "commuting_allowance" +
    "employee_stock_incentive_paid" + "holiday_work_allowance" + "on_call_allowance" +
    "remote_work_allowance" + "select_benefit_payment" + "other_earnings" = 0
    OR
    "base_salary"::bigint + "fixed_overtime_allowance" + "overtime_allowance" + "commuting_allowance" +
    "employee_stock_incentive_paid" + "holiday_work_allowance" + "on_call_allowance" +
    "remote_work_allowance" + "select_benefit_payment" + "other_earnings" = "gross_amount"
  );
