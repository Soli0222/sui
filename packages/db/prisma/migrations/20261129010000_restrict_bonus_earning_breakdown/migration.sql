ALTER TABLE "salary_records"
  ADD CONSTRAINT "salary_records_bonus_has_no_earning_breakdown"
  CHECK (
    "kind" <> 'bonus'
    OR (
      "base_salary" = 0
      AND "fixed_overtime_allowance" = 0
      AND "overtime_allowance" = 0
      AND "commuting_allowance" = 0
      AND "employee_stock_incentive_paid" = 0
      AND "holiday_work_allowance" = 0
      AND "on_call_allowance" = 0
      AND "remote_work_allowance" = 0
      AND "select_benefit_payment" = 0
      AND "other_earnings" = 0
    )
  );
