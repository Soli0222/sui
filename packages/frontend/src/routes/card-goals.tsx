import { cloneElement, useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import type { CardAmountStatus, CardGoal, CardGoalProgress, CardGoalWithProgress, CardMonthlyReviewResponse, CardMonthlyUsage, CardMonthlyUsageSaveResponse, CardPaymentSimulationResponse, CreditCard } from "@sui/shared";
import { Link } from "react-router-dom";
import { Button } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Select } from "../components/ui/select";
import { FormField } from "../components/ui/form-field";
import { MoneyInput, readMoneyDraft } from "../components/ui/money-input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog";
import { ConfirmDialog } from "../components/ui/confirm-dialog";
import { useEditingNavigation } from "../components/editing/editing-navigation";
import { useResource } from "../hooks/use-resource";
import { useToast } from "../hooks/use-toast";
import { apiFetch } from "../lib/api";
import { formatCurrency } from "../lib/format";
import { getCurrentYearMonth, getTodayDate } from "../lib/utils";

const kindLabels = { benefit: "年間利用特典", campaign: "期間限定", budget: "予算" };
const entryLabels = { not_required: "エントリー不要", entered: "エントリー済み", unknown: "エントリー状況不明", entry_required: "要エントリー", entry_expired: "エントリー期限切れ" };
const phaseLabels = { upcoming: "利用期間開始前", active: "利用期間中", ended: "利用期間終了" };
const stateLabels = { unrecorded: "未反映", in_progress: "進行中", final_projected: "上限到達見込み・公式確認待ち", complete: "この目標で追加特典なし", within: "予算内", over_projected: "予算超過見込み", over: "予算超過" };
const statusLabel = (status: CardAmountStatus) => status === "confirmed" ? "確認済み" : "暫定";
const errorText = (error: unknown) => error instanceof Error ? error.message : "操作に失敗しました";

function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return <FormField label={label} htmlFor={id}>{cloneElement(children, { id })}</FormField>;
}

function MoneyField({ id, name, initial, required = true }: { id?: string; name: string; initial?: number | null; required?: boolean }) {
  const [value, setValue] = useState(initial ?? null);
  const [draft, setDraft] = useState<string>();
  return <MoneyInput id={id} name={name} value={value} onChange={setValue} draftValue={draft} onDraftChange={next => setDraft(next.raw)} required={required} />;
}

function money(data: FormData, key: string, optional = false) {
  const parsed = readMoneyDraft(String(data.get(key) ?? ""), "JPY");
  if (optional && parsed.kind === "empty") return null;
  if (parsed.kind !== "valid" || parsed.minorUnits === null) throw new Error("金額は整数で入力してください");
  return parsed.minorUnits;
}

function Progress({ progress: p }: { progress: CardGoalProgress }) {
  return <div className="grid gap-3 text-sm">
    <div className="flex flex-wrap gap-2 text-xs text-ink-2"><span>{phaseLabels[p.phase]}</span><span> / {entryLabels[p.entry]}</span></div>
    <p className={p.state === "over" || p.state === "over_projected" ? "font-medium text-critical" : "font-medium text-brand"}>{stateLabels[p.state]}</p>
    <div className="grid gap-2 sm:grid-cols-2">
      <div>暫定額 <span className="font-data">{p.provisional ? formatCurrency(p.provisional.amount) : "未反映"}</span>
        {p.provisional && <div className="text-xs text-ink-3">基準日 {p.provisional.asOf}</div>}</div>
      <div>確認済み額 <span className="font-data">{p.confirmed ? formatCurrency(p.confirmed.amount) : "未反映"}</span>
        {p.confirmed && <div className="text-xs text-ink-3">基準日 {p.confirmed.asOf} / 確認日 {p.confirmed.confirmedOn}</div>}</div>
    </div>
    {p.nextThreshold && <p>次の閾値 {formatCurrency(p.nextThreshold.threshold)} まで <strong className="font-data">{formatCurrency(p.nextThreshold.remaining)}</strong>（{p.nextThreshold.reward}）</p>}
    {p.budgetRemaining !== null && <p>予算残額 <strong className="font-data">{formatCurrency(p.budgetRemaining)}</strong></p>}
    {p.phase === "ended" && p.thresholds.some(t => t.state !== "achieved") && <p className="text-ink-2">利用期間終了・確認待ち</p>}
    <ul className="grid gap-1 text-xs text-ink-2">{p.thresholds.map(t =>
      <li key={t.threshold}>{formatCurrency(t.threshold)} / {t.reward} / {t.state === "achieved" ? "達成（確認済み）" : t.state === "projected" ? "達成見込み" : "確認待ち"}</li>)}</ul>
    {!p.thresholdsComplete && p.stepSummary && <p className="text-xs text-ink-2">閾値一覧は一部表示。{formatCurrency(p.stepSummary.stepAmount)}ごとに{p.stepSummary.reward}。確認済み {p.stepSummary.confirmedCount} 回 / 基準額で {p.stepSummary.projectedCount} 回到達。</p>}
  </div>;
}

type Editor = { type: "goal"; goal?: CardGoalWithProgress } | { type: "amount"; goal: CardGoalWithProgress } | { type: "usage"; cardId: string; cardName: string; month: string };
type Removal = { path: string; title: string };

export function CardGoalsPage() {
  const [reloadKey, setReloadKey] = useState(0);
  const [month, setMonth] = useState(getCurrentYearMonth);
  const [editor, setEditor] = useState<Editor | null>(null);
  const closeEditor = useCallback(() => setEditor(null), []);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [simulation, setSimulation] = useState<CardPaymentSimulationResponse | null>(null);
  const { toast } = useToast();
  const navigation = useEditingNavigation();
  const { data, loading, error } = useResource(async () => {
    const [cards, goals, review] = await Promise.all([
      apiFetch<CreditCard[]>("/api/credit-cards"),
      apiFetch<CardGoalWithProgress[]>("/api/card-goals"),
      apiFetch<CardMonthlyReviewResponse>(`/api/card-goals/monthly-review?month=${month}`),
    ]);
    return { cards, goals, review };
  }, [reloadKey, month]);
  const reload = () => { setReloadKey(k => k + 1); setSimulation(null); };
  const open = (next: Editor) => navigation.request(() => setEditor(next));
  const remove = async () => {
    if (!removal || busyRef.current) return;
    busyRef.current = true; setBusy(true); setActionError(null);
    try {
      await apiFetch(removal.path, { method: "DELETE" });
      setRemoval(null); reload(); toast({ title: "削除しました" });
    } catch (e) { setActionError(errorText(e)); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const simulate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current) return;
    const form = new FormData(event.currentTarget);
    busyRef.current = true; setBusy(true); setActionError(null); setSimulation(null);
    try {
      setSimulation(await apiFetch<CardPaymentSimulationResponse>("/api/card-goals/simulate", {
        method: "POST", body: JSON.stringify({ amount: money(form, "amount"), date: form.get("date") }),
      }));
    } catch (e) { setActionError(errorText(e)); }
    finally { busyRef.current = false; setBusy(false); }
  };
  return <div className="grid gap-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><h2 className="text-2xl font-semibold">カード目標</h2><p className="mt-2 text-sm text-ink-2">利用特典・キャンペーン・予算を管理。請求額や残高予測とは独立しています。</p></div>
      <Button disabled={loading || !data?.cards.length} onClick={() => open({ type: "goal" })}>目標を追加</Button>
    </header>
    {(error || actionError) && <p role="alert" className="text-sm text-critical">{error ?? actionError}</p>}
    {loading ? <p role="status">読み込み中…</p> : error ? <Button variant="secondary" onClick={reload}>再取得</Button> : data && <>
      {data.cards.length === 0 && <Card><p>先に<Link className="text-brand underline" to="/credit-cards">カードを登録</Link>してください。</p></Card>}
      <section aria-label="カード別の目標" className="grid gap-5">
        {data.cards.map(card => <div key={card.id} className="grid gap-3">
          <h3 className="text-lg font-semibold">{card.name}</h3>
          {!data.goals.some(g => g.creditCardId === card.id) && <p className="text-sm text-ink-3">目標は未登録です。</p>}
          <div className="grid gap-4 xl:grid-cols-2">{data.goals.filter(g => g.creditCardId === card.id).map(goal =>
            <Card key={goal.id} className="grid content-start gap-4" data-testid="card-goal">
              <div><p className="text-xs text-ink-3">{kindLabels[goal.kind]}</p><h4 className="mt-1 text-lg font-semibold break-words">{goal.name}</h4>
                <p className="mt-1 text-xs text-ink-2">{goal.periodStart} 〜 {goal.periodEnd}</p>
                {goal.entryDeadline && <p className="text-xs text-ink-2">エントリー期限 {goal.entryDeadline}</p>}</div>
              <Progress progress={goal.progress} />
              {goal.conditionNote && <p className="whitespace-pre-wrap break-words text-xs text-ink-2">{goal.conditionNote}</p>}
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => open({ type: "amount", goal })}>累計額を記録</Button>
                <Button variant="ghost" onClick={() => open({ type: "goal", goal })}>目標を編集</Button>
                <Button variant="ghost" onClick={() => setRemoval({ path: `/api/card-goals/${goal.id}`, title: `${goal.name}を削除` })}>目標を削除</Button>
              </div>
              <details><summary className="cursor-pointer text-sm text-ink-2">記録履歴（{goal.amounts.length}件）</summary>
                <ul className="mt-2 grid gap-2 text-xs">{[...goal.amounts].reverse().map(a => <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
                  <div>{statusLabel(a.status)} {formatCurrency(a.amount)}<br />基準日 {a.asOf}{a.confirmedOn && <> / 確認日 {a.confirmedOn}</>}
                    {a.memo && <p className="break-words">{a.memo}</p>}</div>
                  <Button variant="ghost" aria-label={`${a.asOf}の${statusLabel(a.status)}記録を削除`} onClick={() => setRemoval({ path: `/api/card-goals/${goal.id}/amounts/${a.id}`, title: `${goal.name}の${a.asOf}の記録（${formatCurrency(a.amount)}）を削除` })}>削除</Button>
                </li>)}</ul>
              </details>
            </Card>)}</div>
        </div>)}
      </section>
      <Card className="grid gap-4">
        <div><h3 className="text-xl font-semibold">決済比較</h3><p className="mt-1 text-sm text-ink-2">予定の支払いが各目標の対象になると仮定した試算です。特典のためだけの購入は勧めません。</p></div>
        <form onSubmit={simulate} className="flex flex-wrap items-end gap-3">
          <Field label="予定の支払額"><MoneyField name="amount" /></Field>
          <Field label="予定日"><Input name="date" type="date" defaultValue={getTodayDate()} required /></Field>
          <Button disabled={busy}>比較する</Button>
        </form>
        {simulation && <div aria-live="polite" className="grid gap-3 text-sm">
          <p className="text-xs text-ink-2">{simulation.note}</p>
          {simulation.cards.map(card => <div key={card.creditCardId} className="grid gap-2 border-t border-line pt-3"><h4 className="font-medium">{card.creditCardName}</h4>
            {card.goals.length === 0 && <p className="text-ink-3">目標なし</p>}
            {card.goals.map(g => <div key={g.goalId} className="grid gap-1">
              <p>{g.goalName} / {entryLabels[g.entry]}</p>
              {!g.applicable ? <p className="text-ink-3">対象外（{g.skipReason === "outside_period" ? "利用期間外" : "エントリー期限切れ"}）</p>
                : g.noFurtherBenefit ? <p>この目標で追加特典なし</p> : <>
                  <p>{formatCurrency(g.baseAmount)} → {formatCurrency(g.afterAmount)}{g.baseUnrecorded && "（記録なしのため0円から試算）"}</p>
                  {g.newlyReached.map(t => <p key={t.threshold} className="text-brand">到達見込み: {formatCurrency(t.threshold)} / {t.reward}</p>)}
                  {g.newlyReachedStepRange && g.newlyReachedStepRange.count > g.newlyReached.length && <p>全 {g.newlyReachedStepRange.count} 回分（{formatCurrency(g.newlyReachedStepRange.firstThreshold)}〜{formatCurrency(g.newlyReachedStepRange.lastThreshold)}、{formatCurrency(g.newlyReachedStepRange.stepAmount)}ごとに{g.newlyReachedStepRange.reward}）。一覧は先頭100件。</p>}
                  {g.nextThreshold && <p>次の閾値まで {formatCurrency(g.nextThreshold.remaining)}</p>}
                  {g.budgetRemainingAfter !== null && <p className={g.budgetExceededAfter ? "text-critical" : ""}>決済後の予算残額 {formatCurrency(g.budgetRemainingAfter)}{g.budgetExceededAfter && "（超過）"}</p>}
                </>}
            </div>)}
          </div>)}
        </div>}
      </Card>
      <Card className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-xl font-semibold">月次振り返り</h3>
          <Field label="利用月"><Input type="month" value={month} onChange={e => { if (e.target.value) setMonth(e.target.value); }} /></Field>
        </div>
        <p className="text-xs text-ink-2">月次利用額は暦月・利用日ベースの純額（返金・取消は一度だけ反映）。銀行引落は含めず、キャンペーンの除外は適用しません。目標の累計額・請求月の金額とは別です。</p>
        {data.review.cards.map(card => <div key={card.creditCardId} className="grid gap-4 border-t border-line pt-4 md:grid-cols-2">
          <div className="grid content-start gap-2">
            <h4 className="font-semibold">{card.creditCardName}</h4><p className="text-xs text-ink-3">{month} の月次利用額</p>
            <p className="font-data text-xl">{card.usage.displayed ? formatCurrency(card.usage.displayed.amount) : "未反映"}</p>
            {card.usage.displayed && <p className="text-xs text-ink-2">{statusLabel(card.usage.displayed.status)} / 基準日 {card.usage.displayed.asOf}{card.usage.displayed.confirmedOn && ` / 確認日 ${card.usage.displayed.confirmedOn}`}</p>}
            <Button className="justify-self-start" variant="secondary" onClick={() => open({ type: "usage", cardId: card.creditCardId, cardName: card.creditCardName, month })}>月次利用額を入力</Button>
            {[card.usage.provisional, card.usage.confirmed].filter((u): u is CardMonthlyUsage => u !== null).map(u =>
              <div key={u.id} className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
                <span>{statusLabel(u.status)} {formatCurrency(u.amount)} / 基準日 {u.asOf}</span>
                <Button variant="ghost" aria-label={`${card.creditCardName}の${statusLabel(u.status)}月次利用額を削除`} onClick={() => setRemoval({ path: `/api/credit-cards/${card.creditCardId}/monthly-usages/${month}/${u.status}`, title: `${card.creditCardName}の${month}の${statusLabel(u.status)}月次利用額を削除` })}>削除</Button>
              </div>)}
          </div>
          <div className="grid content-start gap-4"><p className="text-xs text-ink-3">目標の月末累計（基準日 ≤ {data.review.monthEnd}）</p>
            {card.goals.length === 0 && <p className="text-sm text-ink-3">この月の目標なし</p>}
            {card.goals.map(g => <div key={g.goalId} className="grid gap-2"><h5 className="text-sm font-semibold">{g.goalName}</h5><Progress progress={g.progress} /></div>)}
          </div>
        </div>)}
      </Card>
    </>}
    {editor && <GoalEditor key={editor.type === "goal" ? editor.goal?.id ?? "new" : editor.type === "amount" ? `amount-${editor.goal.id}` : `usage-${editor.cardId}-${editor.month}`} editor={editor} cards={data?.cards ?? []} close={closeEditor} saved={() => { setEditor(null); reload(); toast({ title: "保存しました" }); }} />}
    <ConfirmDialog open={removal !== null} onOpenChange={v => { if (!v && !busyRef.current) { setRemoval(null); setActionError(null); } }} title={removal?.title ?? "削除確認"} description={actionError ?? "この操作は取り消せません。削除しますか？"} confirmLabel={busy ? "削除中…" : "削除する"} onConfirm={() => void remove()} />
  </div>;
}

function GoalEditor({ editor, cards, close, saved }: { editor: Editor; cards: CreditCard[]; close: () => void; saved: () => void }) {
  const goal = editor.type === "goal" ? editor.goal : undefined;
  const [mode, setMode] = useState<CardGoal["tierMode"]>(goal?.tierMode ?? "fixed");
  const [kind, setKind] = useState<CardGoal["kind"]>(goal?.kind ?? "benefit");
  const nextTierId = useRef(goal?.tiers.length ?? 1);
  const [tiers, setTiers] = useState(() => (goal?.tiers.length ? goal.tiers : [{ threshold: 1000000, reward: "特典" }]).map((t, id) => ({ ...t, id })));
  const [status, setStatus] = useState<CardAmountStatus>("provisional");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const navigation = useEditingNavigation();
  const guard = useId();
  useEffect(() => navigation.register(guard, { dirty: false, saving: false, discard: close }), [navigation, guard, close]);
  useEffect(() => navigation.update(guard, { dirty, saving, discard: close }), [navigation, guard, dirty, saving, close]);
  const title = editor.type === "goal" ? goal ? "目標を編集" : "目標を追加" : editor.type === "amount" ? `${editor.goal.name}の累計額を記録` : `${editor.cardName}の月次利用額`;
  const requestClose = () => { if (!savingRef.current) navigation.request(close); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingRef.current) return;
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "");
    savingRef.current = true; setSaving(true); setError(null);
    try {
      if (editor.type === "goal") {
        const fixed = kind === "budget" || mode === "fixed";
        const payload = {
          creditCardId: text("creditCardId"), name: text("name"), kind,
          periodStart: text("periodStart"), periodEnd: text("periodEnd"),
          entryStatus: text("entryStatus"), entryDeadline: text("entryDeadline") || null,
          tierMode: fixed ? "fixed" : "step",
          tiers: fixed ? tiers.map((t, i) => ({ threshold: money(form, `threshold-${i}`), reward: text(`reward-${i}`) })) : [],
          stepAmount: fixed ? null : money(form, "stepAmount"),
          stepMaxCount: fixed ? null : money(form, "stepMaxCount", true),
          stepReward: fixed ? null : text("stepReward") || null,
          conditionNote: text("conditionNote") || null, sortOrder: goal?.sortOrder ?? 0,
        };
        await apiFetch(goal ? `/api/card-goals/${goal.id}` : "/api/card-goals", { method: goal ? "PUT" : "POST", body: JSON.stringify(payload) });
      } else {
        const payload = { amount: money(form, "amount"), asOf: text("asOf"), confirmedOn: status === "confirmed" ? text("confirmedOn") : null };
        if (editor.type === "amount") {
          await apiFetch(`/api/card-goals/${editor.goal.id}/amounts`, { method: "POST", body: JSON.stringify({ ...payload, status, memo: text("memo") || null }) });
        } else {
          const result = await apiFetch<CardMonthlyUsageSaveResponse>(`/api/credit-cards/${editor.cardId}/monthly-usages/${editor.month}/${status}`, { method: "PUT", body: JSON.stringify(payload) });
          if (!result.applied) throw new Error(`保存済みの基準日 ${result.usage.asOf} より古いため保存しませんでした。金額 ${formatCurrency(result.usage.amount)} は変更していません。`);
        }
      }
      saved();
    } catch (e) { setError(errorText(e)); }
    finally { savingRef.current = false; setSaving(false); }
  };
  return <Dialog open onOpenChange={v => { if (!v) requestClose(); }}><DialogContent>
    <DialogTitle className="text-xl font-semibold">{title}</DialogTitle>
    <DialogDescription className="mt-2 text-sm text-ink-2">{editor.type === "amount" ? "除外・返金反映済みの累計額を追記します。差額の入力や再控除はしません。" : editor.type === "usage" ? `${editor.month} の暦月・利用日基準の純額を入力。確認済みは同じ集計範囲の公式値のみ。請求額は代用しません。` : "利用期間・エントリー・公式達成を別々に管理します。"}</DialogDescription>
    <form className="mt-5 grid gap-4" onSubmit={submit} onChange={() => setDirty(true)}>
      <fieldset disabled={saving} className="grid min-w-0 gap-4">
        {editor.type === "goal" ? <>
          <Field label="カード"><Select name="creditCardId" defaultValue={goal?.creditCardId ?? cards[0]?.id}>{cards.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="目標名"><Input name="name" defaultValue={goal?.name ?? ""} maxLength={100} required /></Field>
          <Field label="種別"><Select value={kind} onChange={e => {
            const next = e.target.value as CardGoal["kind"]; setKind(next);
            if (next === "budget") { setMode("fixed"); setTiers(t => t.slice(0, 1)); }
          }}>{Object.entries(kindLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</Select></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="利用期間の開始日"><Input name="periodStart" type="date" defaultValue={goal?.periodStart ?? getTodayDate()} required /></Field>
            <Field label="利用期間の終了日"><Input name="periodEnd" type="date" defaultValue={goal?.periodEnd ?? getTodayDate()} required /></Field>
          </div>
          <Field label="エントリー状況"><Select name="entryStatus" defaultValue={goal?.entryStatus ?? "not_required"}>
            <option value="not_required">不要</option><option value="unknown">不明</option><option value="not_entered">未エントリー</option><option value="entered">済み</option>
          </Select></Field>
          <Field label="エントリー期限（任意）"><Input name="entryDeadline" type="date" defaultValue={goal?.entryDeadline ?? ""} /></Field>
          {kind !== "budget" && <Field label="閾値の方式"><Select value={mode} onChange={e => setMode(e.target.value as CardGoal["tierMode"])}><option value="fixed">固定の閾値</option><option value="step">N円ごと</option></Select></Field>}
          {mode === "fixed" || kind === "budget" ? <div className="grid gap-3">
            {tiers.map((t, i) => <div key={t.id} className="grid gap-2 rounded border border-line p-3">
              <Field label={kind === "budget" ? "予算上限" : `閾値 ${i + 1}`}><MoneyField name={`threshold-${i}`} initial={t.threshold} /></Field>
              <Field label={kind === "budget" ? "予算の説明" : `特典 ${i + 1}`}><Input name={`reward-${i}`} defaultValue={t.reward} maxLength={100} required /></Field>
              {tiers.length > 1 && <Button type="button" variant="ghost" onClick={() => { setTiers(ts => ts.filter((_, n) => n !== i)); setDirty(true); }}>この閾値を削除</Button>}
            </div>)}
            {kind !== "budget" && tiers.length < 20 && <Button type="button" variant="secondary" onClick={() => { const id = nextTierId.current++; setTiers(ts => [...ts, { id, threshold: 0, reward: "" }]); setDirty(true); }}>閾値を追加</Button>}
          </div> : <>
            <Field label="刻みの金額"><MoneyField name="stepAmount" initial={goal?.stepAmount} /></Field>
            <Field label="上限回数（空欄は上限なし、最大100）"><Input name="stepMaxCount" type="number" min={1} max={100} defaultValue={goal?.stepMaxCount ?? ""} /></Field>
            <Field label="特典（任意）"><Input name="stepReward" maxLength={100} defaultValue={goal?.stepReward ?? ""} /></Field>
          </>}
          <Field label="対象条件メモ（任意）"><Input name="conditionNote" maxLength={500} defaultValue={goal?.conditionNote ?? ""} /></Field>
        </> : <>
          <Field label="状態"><Select value={status} onChange={e => setStatus(e.target.value as CardAmountStatus)}><option value="provisional">暫定</option><option value="confirmed">確認済み（公式値を本人が確認）</option></Select></Field>
          <Field label={editor.type === "amount" ? "累計算入額" : "月次利用額（負値可）"}><MoneyField name="amount" /></Field>
          <Field label="基準日"><Input name="asOf" type="date" defaultValue={getTodayDate()} min={editor.type === "amount" ? editor.goal.periodStart : `${editor.month}-01`} max={getTodayDate()} required /></Field>
          {status === "confirmed" && <Field label="確認日"><Input name="confirmedOn" type="date" defaultValue={getTodayDate()} max={getTodayDate()} required /></Field>}
          {editor.type === "amount" && <Field label="メモ（任意）"><Input name="memo" maxLength={200} /></Field>}
        </>}
      </fieldset>
      {error && <p role="alert" className="text-sm text-critical">{error}</p>}
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" disabled={saving} onClick={requestClose}>キャンセル</Button><Button disabled={saving}>{saving ? "保存中…" : "保存する"}</Button></div>
    </form>
  </DialogContent></Dialog>;
}
