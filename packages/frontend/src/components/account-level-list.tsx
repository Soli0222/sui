import type { SupportedCurrencyCode } from "@sui/shared";
import { Layers, Wallet } from "lucide-react";
import { formatCurrencyParts, formatDateTime, formatDateWithYear } from "../lib/format";
import { cn } from "../lib/utils";

export type AccountLevelRow = {
  id: string | "total";
  name: string;
  currentBalance: number;
  currentBalanceJpy: number;
  currencyCode: SupportedCurrencyCode;
  minBalance: number;
  minBalanceJpy: number;
  minBalanceDate: string;
  firstNegativeDate?: string;
  lastReconciledAt?: string | null;
  warningLevel: "none" | "yellow" | "red";
};

const labelByWarningLevel: Record<AccountLevelRow["warningLevel"], string> = {
  none: "問題なし",
  yellow: "可処分残高に注意",
  red: "赤字見込み",
};

const columns = "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 md:grid-cols-[minmax(0,1fr)_minmax(8rem,0.45fr)_minmax(8rem,0.35fr)_minmax(9rem,0.45fr)]";

export function AccountLevelList({
  rows,
  selectedId,
  onSelect,
}: {
  rows: AccountLevelRow[];
  selectedId: string | "total";
  onSelect: (id: string | "total") => void;
}) {
  return (
    <div className="rounded-m bg-surface-2 px-2.5 py-0.5 md:px-3">
      <div aria-hidden="true" className={cn(columns, "hidden px-2.5 py-2 text-xs font-medium text-ink-2 md:grid")}>
        <span>口座</span><span>状態</span><span className="text-right">現在残高</span><span className="text-right">期間内最小</span>
      </div>
      <div className="divide-y divide-line md:border-t md:border-line">
      {rows.map((row) => {
        const isSelected = selectedId === row.id;
        const isTotal = row.id === "total";
        const Icon = isTotal ? Layers : Wallet;
        const current = formatCurrencyParts(row.currentBalance, row.currencyCode, row.currentBalanceJpy);
        const minimum = formatCurrencyParts(row.minBalance, row.currencyCode, row.minBalanceJpy);

        return (
          <div key={row.id} className="py-0.5">
          <button
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(row.id)}
            className={cn(
              columns, "w-full min-w-0 items-center gap-y-1 rounded-s px-2.5 py-1.5 text-left transition-colors hover:bg-brand-tint",
              isSelected && "bg-brand-tint",
            )}
          >
            <span className="order-1 flex min-w-0 items-center gap-2.5 md:order-0" data-testid="account-level-info">
              <span className={cn("hidden size-7 shrink-0 place-items-center rounded-s md:grid", isSelected ? "bg-brand-tint text-brand" : "bg-surface-1 text-ink-2")}>
                <Icon aria-hidden="true" className="size-3.5" />
              </span>
              <span className="min-w-0">
                <span className="block break-words text-sm font-semibold">{row.name}</span>
                {isTotal ? <span className="block text-xs text-ink-3">{rows.length - 1}口座の合計</span> : null}
                {row.lastReconciledAt ? <span className="block text-xs text-ink-3">最終照合 {formatDateTime(row.lastReconciledAt)}</span> : null}
              </span>
            </span>
            <span className="order-3 text-xs md:order-0">
              {!isTotal ? (
                <span className={cn("inline-block rounded-s", row.warningLevel !== "none" && "px-1.5 py-0.5",
                  row.warningLevel === "red" ? "bg-critical-tint text-critical" : row.warningLevel === "yellow" ? "bg-warning-tint text-warning" : "text-ink-3")}>
                  {row.firstNegativeDate ? `${row.firstNegativeDate.slice(5).replace(/^0/, "").replace(/-0?/, "/")} ` : ""}{labelByWarningLevel[row.warningLevel]}
                </span>
              ) : null}
            </span>
            <span className="order-2 min-w-0 text-right text-sm font-semibold md:order-0" data-testid="account-level-amounts">
              <span className="block overflow-x-auto whitespace-nowrap">{current.primary}</span>
              {current.secondary ? <span className="block overflow-x-auto text-xs text-ink-3">{current.secondary}</span> : null}
            </span>
            <span className="order-4 min-w-0 text-right text-xs text-ink-2 md:order-0">
              <span className={cn("block overflow-x-auto whitespace-nowrap", row.minBalance < 0 && (row.warningLevel === "red" ? "text-critical" : "text-warning"))}>
                <span className="me-1 text-ink-3 md:sr-only">期間内最小</span>{minimum.primary}
              </span>
              <span className="block text-[11px] text-ink-3">
                {minimum.secondary ? `${minimum.secondary} · ` : ""}{formatDateWithYear(row.minBalanceDate)}
              </span>
            </span>
          </button>
          </div>
        );
      })}
      </div>
    </div>
  );
}
