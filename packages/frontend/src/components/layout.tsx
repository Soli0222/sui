import type { DashboardResponse } from "@sui/shared";
import type { PropsWithChildren } from "react";
import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { OfflineBanner } from "./offline-banner";
import { apiFetch } from "../lib/api";
import { cn } from "../lib/utils";
import {
  Banknote,
  BarChart3,
  CalendarDays,
  CreditCard,
  Heart,
  Inbox,
  Landmark,
  LayoutGrid,
  ListChecks,
  Repeat,
  Settings,
  Target,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";

type NavItem = { to: string; label: string; icon: typeof Wallet };
type NavGroup = { heading: string; items: NavItem[] };

const navGroups: NavGroup[] = [
  { heading: "毎日見る", items: [{ to: "/", label: "ダッシュボード", icon: LayoutGrid }] },
  {
    heading: "記録",
    items: [
      { to: "/transactions", label: "取引履歴", icon: ListChecks },
      { to: "/salaries", label: "給与", icon: Banknote },
      { to: "/furusato", label: "ふるさと", icon: Heart },
    ],
  },
  {
    heading: "資産と負債",
    items: [
      { to: "/accounts", label: "口座管理", icon: Wallet },
      { to: "/credit-cards", label: "クレカ管理", icon: CreditCard },
      { to: "/card-goals", label: "カード目標", icon: Target },
      { to: "/loans", label: "ローン管理", icon: Landmark },
      { to: "/splits", label: "割り勘", icon: Users },
    ],
  },
  {
    heading: "定期",
    items: [
      { to: "/recurring", label: "予定収支", icon: Repeat },
      { to: "/subscriptions", label: "サブスク", icon: CalendarDays },
    ],
  },
  {
    heading: "システム",
    items: [
      { to: "/data", label: "データ管理", icon: Inbox },
      { to: "/settings", label: "設定", icon: Settings },
    ],
  },
];

const allNavItems = navGroups.flatMap((group) => group.items);

// モバイル下部タブバー。ハンバーガー＋2 列グリッドの代わりに、週次ループに沿う 4 項目のみを常設する。
const mobileTabs: Array<{ key: string; label: string; icon: typeof Wallet; to?: string; groupItems?: NavItem[] }> = [
  { key: "dashboard", label: "ダッシュボード", icon: LayoutGrid, to: "/" },
  { key: "transactions", label: "取引", icon: ListChecks, to: "/transactions" },
  {
    key: "assets",
    label: "資産",
    icon: Wallet,
    groupItems: navGroups.find((group) => group.heading === "資産と負債")?.items,
  },
  {
    key: "more",
    label: "その他",
    icon: BarChart3,
    groupItems: [
      ...(navGroups.find((group) => group.heading === "記録")?.items ?? []),
      ...(navGroups.find((group) => group.heading === "定期")?.items ?? []),
      ...(navGroups.find((group) => group.heading === "システム")?.items ?? []),
    ],
  },
];

/** サイドバーのダッシュボード項目に出す未確定（予定日超過）件数。取得失敗時は静かに省略する。 */
function useOverdueCount(pathname: string) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch<DashboardResponse>("/api/dashboard?applyOffset=true")
      .then((response) => {
        if (active) {
          setCount(response.overdueForecast.length);
        }
      })
      .catch(() => {
        // バッジは補助情報なので、失敗しても画面を邪魔しない。
      });

    return () => {
      active = false;
    };
    // ページ遷移のたびに件数を追随させる（確定操作後の反映のため）。
  }, [pathname]);

  return count;
}

export function AppLayout({ children }: PropsWithChildren) {
  const [openTabKey, setOpenTabKey] = useState<string | null>(null);
  const { pathname } = useLocation();
  const overdueCount = useOverdueCount(pathname);
  const currentItem =
    allNavItems.find((item) => (item.to === "/" ? pathname === "/" : pathname.startsWith(item.to))) ?? allNavItems[0];

  return (
    <>
      <OfflineBanner />
      <div className="flex min-h-screen w-full flex-col lg:flex-row">
        <header className="flex min-h-12 items-center gap-3 border-b border-line bg-sidebar px-4 lg:hidden">
          <BrandMark />
          <span className="truncate border-s border-line ps-3 text-xs font-medium text-ink-2">{currentItem.label}</span>
        </header>

        <aside className="hidden w-[228px] shrink-0 border-e border-line bg-sidebar lg:block">
          <nav aria-label="メインナビゲーション" className="sticky top-0 max-h-dvh overflow-y-auto px-3.5 pt-7 pb-5">
            <div className="mb-6 px-2"><BrandMark /></div>
            <div className="grid gap-3.5">
            {navGroups.map((group) => (
              <div key={group.heading} className="grid gap-1">
                <div className="px-2.5 text-xs font-semibold text-ink-2">
                  {group.heading}
                </div>
                <div className="grid gap-0.5">
                  {group.items.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className={({ isActive }) =>
                        cn(
                          "group flex min-w-0 items-center gap-2.5 rounded-s px-2.5 py-1.5 text-[13px] leading-[18px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                          isActive ? "bg-brand-tint font-semibold text-brand" : "text-ink hover:bg-brand-tint",
                        )
                      }
                    >
                      <item.icon aria-hidden="true" className="size-4 shrink-0 text-ink-2 group-aria-[current=page]:text-brand" strokeWidth={1.65} />
                      <span className="truncate">{item.label}</span>
                      {item.to === "/" && overdueCount > 0 ? (
                        <span
                          aria-label={`未確定 ${overdueCount} 件`}
                          className="ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-s bg-warning-tint px-1.5 text-xs font-semibold text-warning"
                        >
                          {overdueCount}
                        </span>
                      ) : null}
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
            </div>
          </nav>
        </aside>

        <main className="mx-auto w-full min-w-0 max-w-[1560px] flex-1 px-4 pt-5 pb-20 sm:px-7 sm:pt-7 lg:px-10 lg:pt-9 lg:pb-12">{children}</main>

        <nav
          aria-label="モバイルナビゲーション"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-sidebar pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <div className="grid grid-cols-4">
            {mobileTabs.map((tab) => {
              const isActive = tab.to
                ? tab.to === "/"
                  ? pathname === "/"
                  : pathname.startsWith(tab.to)
                : (tab.groupItems ?? []).some((item) => pathname.startsWith(item.to));

              if (tab.to) {
                return (
                  <NavLink
                    key={tab.key}
                    to={tab.to}
                    aria-label={tab.label}
                    onClick={() => setOpenTabKey(null)}
                    className={cn(
                      "flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset",
                      isActive ? "text-brand" : "text-ink-2",
                    )}
                  >
                    <span className="relative">
                      <tab.icon aria-hidden="true" className="h-5 w-5" />
                      {tab.to === "/" && overdueCount > 0 ? (
                        <span
                          aria-label={`未確定 ${overdueCount} 件`}
                          className="absolute -right-2.5 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-warning-tint px-1 text-[10px] font-semibold leading-4 text-warning"
                        >
                          {overdueCount}
                        </span>
                      ) : null}
                    </span>
                    <span aria-hidden="true" className="whitespace-nowrap">{tab.key === "dashboard" ? "ホーム" : tab.label}</span>
                  </NavLink>
                );
              }

              return (
                <button
                  key={tab.key}
                  type="button"
                  aria-expanded={openTabKey === tab.key}
                  onClick={() => setOpenTabKey((current) => (current === tab.key ? null : tab.key))}
                  className={cn(
                    "flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset",
                    isActive || openTabKey === tab.key ? "text-brand" : "text-ink-2",
                  )}
                >
                  <tab.icon aria-hidden="true" className="h-5 w-5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
          {openTabKey ? (
            <div className="absolute inset-x-3 bottom-[calc(100%+0.5rem)] grid max-h-[calc(100dvh-5rem)] gap-1 overflow-y-auto rounded-m bg-surface-1 p-2 shadow-elev-1">
              {mobileTabs
                .find((tab) => tab.key === openTabKey)
                ?.groupItems?.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setOpenTabKey(null)}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-2.5 rounded-[var(--radius-s)] px-3 py-2.5 text-sm font-medium transition",
                        isActive ? "bg-brand-tint text-brand" : "text-ink-2 hover:bg-surface-2",
                      )
                    }
                  >
                    <item.icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                    {item.label}
                  </NavLink>
                ))}
            </div>
          ) : null}
        </nav>
      </div>
    </>
  );
}

function BrandMark() {
  return (
    <div className="flex items-center gap-2.5 text-lg leading-none font-bold tracking-tight lg:text-2xl">
      <span className="grid size-6 place-items-center rounded-s bg-brand-tint text-brand lg:size-8">
        <TrendingUp aria-hidden="true" className="size-3.5 lg:size-4" strokeWidth={1.75} />
      </span>
      sui
    </div>
  );
}
