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
