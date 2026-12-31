import { ChevronRight } from "lucide-react";
import { formatCurrency } from "../lib/format";

export function LevelHeader({
  applyOffset,
  totalBalance,
  minBalanceLabel,
  onMinBalanceClick,
  nextIncomeLabel,
  nextExpenseLabel,
}: {
  applyOffset: boolean;
  totalBalance: number;
  minBalanceLabel: string;
  onMinBalanceClick?: () => void;
  nextIncomeLabel: string;
  nextExpenseLabel: string;
}) {
  const balanceLabel = applyOffset ? "可処分残高" : "実残高";
  return (
    <div className="min-w-0">
      <div>
        <h1 aria-label={`${balanceLabel}（全口座）`} className="text-sm font-semibold text-ink-2">{balanceLabel}</h1>
        <p className="mt-0.5 break-words text-[34px] leading-tight font-semibold tracking-tight sm:text-[40px]">
          {formatCurrency(totalBalance)}
        </p>
      </div>
      <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs sm:mt-3">
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <dt className="text-ink-3">期間内最小</dt>
          <dd className="font-semibold">
            {onMinBalanceClick ? (
              <button
                type="button"
                aria-label="期間内最小の内訳を表示"
                onClick={onMinBalanceClick}
                className="inline-flex items-center gap-0.5 rounded-s text-brand hover:text-brand-hover hover:underline"
              >
                {minBalanceLabel}<ChevronRight aria-hidden="true" className="size-3" />
              </button>
            ) : minBalanceLabel}
          </dd>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <dt className="text-ink-3">次の収入</dt>
          <dd className="font-medium">{nextIncomeLabel}</dd>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <dt className="text-ink-3">次の支出</dt>
          <dd className="font-medium">{nextExpenseLabel}</dd>
        </div>
      </dl>
    </div>
  );
}
