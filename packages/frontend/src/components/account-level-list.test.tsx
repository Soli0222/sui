import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AccountLevelList, type AccountLevelRow } from "./account-level-list";

afterEach(() => {
  cleanup();
});

const baseRows: AccountLevelRow[] = [
  {
    id: "usd",
    name: "USD Wallet",
    currentBalance: 200000,
    currentBalanceJpy: 30000000,
    currencyCode: "USD",
    minBalance: 10000,
    minBalanceJpy: 1500000,
    minBalanceDate: "2026-07-11",
    warningLevel: "none",
  },
  {
    id: "jpy",
    name: "JPY Wallet",
    currentBalance: 1000000,
    currentBalanceJpy: 1000000,
    currencyCode: "JPY",
    minBalance: 500000,
    minBalanceJpy: 500000,
    minBalanceDate: "2026-07-11",
    warningLevel: "yellow",
  },
  {
    id: "eur",
    name: "EUR Wallet",
    currentBalance: 10000,
    currentBalanceJpy: 1700000,
    currencyCode: "EUR",
    minBalance: 5000,
    minBalanceJpy: 850000,
    minBalanceDate: "2026-07-11",
    warningLevel: "red",
  },
];

describe("AccountLevelList", () => {
  it("renders account names, balances, and min balance dates", () => {
    render(<AccountLevelList rows={baseRows} selectedId="total" onSelect={() => {}} />);

    expect(screen.getByText("USD Wallet")).toBeVisible();
    expect(screen.getByText("JPY Wallet")).toBeVisible();
    expect(screen.getByText("EUR Wallet")).toBeVisible();

    expect(screen.getByText("$2,000.00")).toBeVisible();
    expect(screen.getByText(/[¥￥]30,000,000/)).toBeVisible();
    expect(screen.getByText(/[¥￥]1,000,000/)).toBeVisible();
    expect(screen.getByText("€100.00")).toBeVisible();

    expect(screen.getAllByRole("button", { name: /期間内最小/ })).toHaveLength(3);
    expect(screen.getAllByText(/2026年7月11日/)).toHaveLength(3);
  });

  it("exposes the selected account to assistive technology", () => {
    render(<AccountLevelList rows={baseRows} selectedId="jpy" onSelect={() => {}} />);

    expect(screen.getByRole("button", { name: /JPY Wallet/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /USD Wallet/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("calls onSelect when a row is clicked", () => {
    const onSelect = vi.fn();
    render(<AccountLevelList rows={baseRows} selectedId="total" onSelect={onSelect} />);

    fireEvent.click(screen.getByRole("button", { name: /EUR Wallet/ }));
    expect(onSelect).toHaveBeenCalledWith("eur");
  });

  it("distinguishes a real shortfall from a disposable-balance warning", () => {
    render(<AccountLevelList rows={baseRows} selectedId="total" onSelect={() => {}} />);
    expect(screen.getByRole("button", { name: /USD Wallet/ })).toHaveTextContent("問題なし");
    expect(screen.getByRole("button", { name: /JPY Wallet/ })).toHaveTextContent("可処分残高に注意");
    expect(screen.getByRole("button", { name: /EUR Wallet/ })).toHaveTextContent("赤字見込み");
  });
});
