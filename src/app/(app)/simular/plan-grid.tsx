"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { applyPlanAction, suggestPlansAction } from "@/app/actions/simulation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PANEL, PRIMARY_ACTION } from "@/components/page-shell";
import { formatDateBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import {
  MAX_PLANS,
  encodeScenario,
  formsFor,
  hasPastDates,
  isCardForm,
  payLabel,
  planLabel,
  scenarioHref,
  scenarioSchema,
  type Cell,
  type Scenario,
  type ScenarioItem,
} from "@/lib/scenario";
import type { Evaluation, InvoiceRow, SuggestResult } from "@/lib/simulation";

const icon = "material-symbols-outlined";
const shortDate = (iso: string) => formatDateBR(iso).slice(0, 5);
/** Negativo com o sinal "−R$" (não só cor) e a palavra "negativo" para leitor de tela. */
function Money({ cents, signed = false }: { cents: number; signed?: boolean }) {
  if (cents < 0) {
    return (
      <>
        <span className="sr-only">negativo </span>−{formatBRL(-cents)}
      </>
    );
  }
  return <>{signed && cents > 0 ? "+" : ""}{formatBRL(cents)}</>;
}

const TH = "py-1 text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant";
const SECONDARY = "flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-outline-variant px-3.5 text-body-md font-medium text-on-surface transition-colors hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";

type Choice = { id: number; name: string };

/** Pior para melhor: maior menor saldo, desempate pelo "pode gastar por dia". */
const rank = (e: Evaluation) => e.lowestCents * 1_000 + Math.min(e.perDayCents, 999);

export function PlanGrid({
  scenario,
  base,
  evaluations,
  invoices,
  cardName,
  accounts,
  cards,
  ctx,
  today,
}: {
  scenario: Scenario;
  base: Evaluation;
  evaluations: Evaluation[];
  /** Faturas do cartão do Cenário que algum Plano muda. */
  invoices: InvoiceRow[];
  cardName: string | null;
  accounts: Choice[];
  cards: Choice[];
  ctx: { accountId: number; cardId: number | null };
  today: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState<number | null>(null);
  const [suggestion, setSuggestion] = useState<{ status: "loading" } | { status: "error"; message: string } | { status: "done"; result: SuggestResult }>();
  const [searching, startSearch] = useTransition();
  const hasCard = cards.length > 0;
  const { plans, items } = scenario;
  // A fatura só interessa quando algum Plano usa cartão; o limite, quando o cartão tem um cadastrado.
  const usesCard = plans.some((p) => p.cells.some((c) => isCardForm(c.pay)));
  const showLimit = usesCard && base.creditLimitCents !== null;
  const showInvoices = usesCard && (invoices.length > 0 || showLimit);

  const bestIndex = (() => {
    if (evaluations.length < 2) return -1;
    const best = evaluations.reduce((b, e, i) => (rank(e) > rank(evaluations[b]) ? i : b), 0);
    return evaluations.some((e) => rank(e) < rank(evaluations[best])) ? best : -1;
  })();

  /** Troca a URL pelo novo Cenário; o servidor recalcula as colunas. Nada é gravado. */
  function go(next: Scenario) {
    const parsed = scenarioSchema(today).safeParse(next);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Não foi possível aplicar essa mudança.");
      return;
    }
    setError(undefined);
    startTransition(() => router.replace(scenarioHref(next), { scroll: false }));
  }

  const setCell = (p: number, i: number, cell: Cell) =>
    go({ ...scenario, plans: plans.map((plan, pi) => (pi === p ? { cells: plan.cells.map((c, ci) => (ci === i ? cell : c)) } : plan)) });
  const addPlan = (cells?: Cell[]) => go({ ...scenario, plans: [...plans, { cells: cells ?? plans.at(-1)!.cells }] });
  const replacePlan = (p: number, cells: Cell[]) => go({ ...scenario, plans: plans.map((plan, pi) => (pi === p ? { cells } : plan)) });
  const removePlan = (p: number) => go({ ...scenario, plans: plans.filter((_, pi) => pi !== p) });

  function suggest() {
    setSuggestion({ status: "loading" });
    startSearch(async () => {
      const result = await suggestPlansAction(encodeScenario(scenario));
      setSuggestion("error" in result ? { status: "error", message: result.error } : { status: "done", result });
    });
  }

  const editHref = (i: number) => scenarioHref(scenario, "/simular/item", { i: String(i) });
  const select = "min-h-11 rounded-lg border border-outline-variant/40 bg-surface-container-low px-2.5 text-body-sm text-on-surface focus-visible:outline-2 focus-visible:outline-primary";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <Link href={scenarioHref(scenario, "/simular/item")} className={PRIMARY_ACTION}>
          <span aria-hidden className={`${icon} text-body-lg font-bold`}>add</span>
          <span>Item</span>
        </Link>
        <button type="button" onClick={suggest} disabled={searching || items.length === 0} className={SECONDARY}>
          <span aria-hidden className={`${icon} text-[18px]`}>auto_awesome</span>
          {searching ? "Procurando…" : "Sugerir melhor plano"}
        </button>
        {plans.length < MAX_PLANS && (
          <button type="button" onClick={() => addPlan()} className={SECONDARY}>
            + Plano
          </button>
        )}
        {(accounts.length > 1 || cards.length > 1) && (
          <div className="ml-auto flex flex-wrap items-center gap-2 text-body-sm text-on-surface-variant">
            {accounts.length > 1 && (
              <label className="flex items-center gap-1.5">
                Conta
                <select className={select} value={ctx.accountId} onChange={(e) => go({ ...scenario, accountId: Number(e.target.value) })}>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </label>
            )}
            {cards.length > 1 && (
              <label className="flex items-center gap-1.5">
                Cartão
                <select className={select} value={ctx.cardId ?? ""} onChange={(e) => go({ ...scenario, cardId: Number(e.target.value) })}>
                  {cards.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </div>

      {hasPastDates(scenario, today) && (
        <p role="status" className="rounded-lg border border-tertiary/40 bg-tertiary/10 px-3.5 py-2.5 text-body-sm text-tertiary">
          Há datas no passado: o resultado considera hoje.
        </p>
      )}
      {!hasCard && <p className="text-body-sm text-on-surface-variant">Cadastre um cartão para ver opções de cartão.</p>}
      {error && <p role="alert" className="error">{error}</p>}

      {suggestion && (
        <SuggestPanel
          state={suggestion}
          scenario={scenario}
          onRetry={suggest}
          onClose={() => setSuggestion(undefined)}
          onUse={(cells, replace) => (replace === undefined ? addPlan(cells) : replacePlan(replace, cells))}
        />
      )}

      {/* Desktop: tabela única, com a resposta antes da configuração (DD1) */}
      <section className={`${PANEL} hidden md:block`} aria-label="Comparação de planos" aria-busy={pending}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-right">
              <th scope="col" className="w-48 text-left"><span className="sr-only">Medida</span></th>
              <th scope="col" className={`${TH} px-3 text-on-surface-variant`}>Sem compra</th>
              {plans.map((_, p) => (
                <th key={p} scope="col" className={`${TH} px-3 ${p === bestIndex ? "rounded-t-lg ring-1 ring-primary" : ""}`}>
                  <span className="inline-flex items-center gap-1.5">
                    {p === bestIndex && <span className="rounded bg-primary/10 px-1.5 text-[10px] text-primary">Melhor</span>}
                    {planLabel(p)}
                    {plans.length > 1 && (
                      <button type="button" aria-label={`Remover ${planLabel(p)}`} onClick={() => removePlan(p)} className="flex h-11 w-11 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface">
                        <span aria-hidden className={`${icon} text-[16px]`}>close</span>
                      </button>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody aria-live="polite">
            {METRICS.map((m) => (
              <tr key={m.key} className="border-t border-outline-variant/20 text-right align-top">
                <th scope="row" className="py-2.5 pr-3 text-left font-medium">{m.label}</th>
                <td className="px-3 py-2.5 text-on-surface-variant tabular-nums">{m.render(base)}</td>
                {evaluations.map((e, p) => (
                  <td key={p} className={`px-3 py-2.5 tabular-nums ${p === bestIndex ? "ring-1 ring-primary" : ""}`}>
                    <span className={m.bad(e) ? "text-error" : ""}>{m.render(e)}</span>
                    <Delta metric={m} plan={e} base={base} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {showInvoices && (
            <tbody aria-live="polite">
              <tr className="border-t border-outline-variant/20">
                <th scope="colgroup" colSpan={2 + plans.length} className={`${TH} pt-3 text-left`}>
                  {invoicesTitle(cardName)}
                </th>
              </tr>
              {invoices.map((row) => (
                <tr key={row.closingDate} className="text-right align-top">
                  <th scope="row" className="py-2 pr-3 text-left font-medium">
                    Fatura {shortDate(row.closingDate)}
                    <span className="block text-xs font-normal text-on-surface-variant">vence {shortDate(row.dueDate)}</span>
                  </th>
                  <td className="px-3 py-2 tabular-nums text-on-surface-variant">{formatBRL(row.baseCents)}</td>
                  {row.planCents.map((cents, p) => (
                    <td key={p} className={`px-3 py-2 tabular-nums ${p === bestIndex ? "ring-1 ring-primary" : ""}`}>
                      {formatBRL(cents)}
                      <InvoiceDelta cents={cents - row.baseCents} />
                    </td>
                  ))}
                </tr>
              ))}
              {showLimit && (
                <tr className="text-right align-top">
                  <th scope="row" className="py-2 pr-3 text-left font-medium">Limite comprometido</th>
                  <td className="px-3 py-2 tabular-nums text-on-surface-variant">{limitText(base)}</td>
                  {evaluations.map((e, p) => (
                    <td key={p} className={`px-3 py-2 tabular-nums ${overLimit(e) ? "text-error" : ""} ${p === bestIndex ? "ring-1 ring-primary" : ""}`}>
                      {limitText(e)}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          )}
          <tbody>
            {items.map((item, i) => (
              <tr key={i} className="border-t border-outline-variant/20 text-right align-middle">
                <th scope="row" className="py-2 pr-3 text-left font-medium">
                  <Link href={editHref(i)} className="inline-flex min-h-11 items-center underline-offset-2 hover:underline">{item.name}</Link>
                  <span className="block text-xs font-normal text-on-surface-variant">
                    {formatBRL(item.amountCents)}{item.type === "mensal" ? "/mês" : ""}
                  </span>
                </th>
                <td className="px-3 py-2 text-on-surface-variant">—</td>
                {plans.map((plan, p) => (
                  <td key={p} className={`relative px-3 py-2 ${p === bestIndex ? "ring-1 ring-primary" : ""}`}>
                    <CellEditor item={item} cell={plan.cells[i]} label={`${item.name} no ${planLabel(p)}`} hasCard={hasCard} onSave={(c) => setCell(p, i, c)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-outline-variant/20">
              <td />
              <td />
              {plans.map((_, p) => (
                <td key={p} className={`px-3 py-3 text-right ${p === bestIndex ? "rounded-b-lg ring-1 ring-primary" : ""}`}>
                  <button type="button" onClick={() => setConfirming(p)} aria-label={`Aplicar ${planLabel(p)}`} className={SECONDARY + " ml-auto"}>Aplicar</button>
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </section>

      {/* Celular: tabela transposta, cada Plano é uma linha (DD6) */}
      <section className="space-y-3 md:hidden" aria-label="Comparação de planos" aria-busy={pending}>
        <div className={PANEL + " !p-4"}>
          <p className={`${TH} mb-2`}>Sem compra</p>
          <MetricList plan={base} base={null} muted />
          {showInvoices && <InvoiceList rows={invoices} plan={null} evaluation={base} showLimit={showLimit} cardName={cardName} />}
        </div>
        {plans.map((plan, p) => (
          <div key={p} className={`${PANEL} !p-4 ${p === bestIndex ? "ring-1 ring-primary" : ""}`}>
            <p className="flex items-center gap-1.5 font-semibold">
              {planLabel(p)}
              {p === bestIndex && <span className="rounded bg-primary/10 px-1.5 text-[10px] text-primary">Melhor</span>}
            </p>
            <MetricList plan={evaluations[p]} base={base} />
            {showInvoices && <InvoiceList rows={invoices} plan={p} evaluation={evaluations[p]} showLimit={showLimit} cardName={cardName} />}
            <details className="mt-2">
            <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs text-on-surface-variant [&::-webkit-details-marker]:hidden">Como pagar ▾</summary>
            <div className="space-y-2 border-t border-outline-variant/20 pt-3">
              {items.map((item, i) => (
                <div key={i} className="flex items-center justify-between gap-2">
                  <Link href={editHref(i)} className="inline-flex min-h-11 min-w-0 items-center truncate text-body-sm font-medium hover:underline">{item.name}</Link>
                  <CellEditor item={item} cell={plan.cells[i]} label={`${item.name} no ${planLabel(p)}`} hasCard={hasCard} onSave={(c) => setCell(p, i, c)} inline />
                </div>
              ))}
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setConfirming(p)} aria-label={`Aplicar ${planLabel(p)}`} className={SECONDARY}>Aplicar</button>
                {plans.length > 1 && (
                  <button type="button" onClick={() => removePlan(p)} aria-label={`Remover ${planLabel(p)}`} className={SECONDARY}>Remover</button>
                )}
              </div>
            </div>
            </details>
          </div>
        ))}
      </section>

      {confirming !== null && <ApplyDialog scenario={scenario} plan={confirming} onCancel={() => setConfirming(null)} />}
    </>
  );
}

// --- números -----------------------------------------------------------------------------------------------

type Metric = {
  key: string;
  label: string;
  render: (e: Evaluation) => React.ReactNode;
  bad: (e: Evaluation) => boolean;
  /** Diferença contra "Sem compra": positivo = melhor. null = sem diferença numérica. */
  diff: ((e: Evaluation, base: Evaluation) => number) | null;
};

const METRICS: Metric[] = [
  { key: "menor", label: "Menor saldo (6 meses)", render: (e) => <Money cents={e.lowestCents} />, bad: (e) => e.lowestCents < 0, diff: (e, b) => e.lowestCents - b.lowestCents },
  { key: "negativo", label: "Fica negativo em", render: (e) => (e.firstNegative ? shortDate(e.firstNegative) : "nunca"), bad: (e) => e.firstNegative !== null, diff: null },
  { key: "dia", label: "Pode gastar por dia", render: (e) => <Money cents={e.perDayCents} />, bad: (e) => e.perDayCents === 0, diff: (e, b) => e.perDayCents - b.perDayCents },
];

function Delta({ metric, plan, base }: { metric: Metric; plan: Evaluation; base: Evaluation }) {
  const d = metric.diff?.(plan, base);
  if (d === undefined || d === 0) return null;
  return (
    <span className={`block text-xs ${d < 0 ? "text-error" : "text-primary"}`}>
      <Money cents={d} signed /> <span className="sr-only">contra sem compra</span>
    </span>
  );
}

function MetricList({ plan, base, muted = false }: { plan: Evaluation; base: Evaluation | null; muted?: boolean }) {
  return (
    <dl aria-live="polite" className="mt-2 grid grid-cols-3 gap-2 text-sm">
      {METRICS.map((m) => (
        <div key={m.key}>
          <dt className="text-[10px] font-semibold uppercase leading-tight tracking-wider text-on-surface-variant">{m.label}</dt>
          <dd className={`tabular-nums ${muted ? "text-on-surface-variant" : m.bad(plan) ? "text-error" : ""}`}>{m.render(plan)}</dd>
          {base && <Delta metric={m} plan={plan} base={base} />}
        </div>
      ))}
    </dl>
  );
}

// --- fatura do cartão ----------------------------------------------------------------------------------------

const invoicesTitle = (cardName: string | null) => (cardName ? `Faturas de ${cardName}` : "Faturas do cartão");
const overLimit = (e: Evaluation) => e.creditLimitCents !== null && (e.creditUsedCents ?? 0) > e.creditLimitCents;
const limitText = (e: Evaluation) => `${formatBRL(e.creditUsedCents ?? 0)} de ${formatBRL(e.creditLimitCents ?? 0)}`;

/** Fatura maior é pior: aumento em vermelho com "+", redução em verde. */
function InvoiceDelta({ cents }: { cents: number }) {
  if (cents === 0) return null;
  return (
    <span className={`block text-xs ${cents > 0 ? "text-error" : "text-primary"}`}>
      {cents > 0 ? "+" : "−"}{formatBRL(Math.abs(cents))} <span className="sr-only">contra sem compra</span>
    </span>
  );
}

/** Celular: as faturas dentro do card do Plano (ou de "Sem compra", sem diferença). */
function InvoiceList({ rows, plan, evaluation, showLimit, cardName }: { rows: InvoiceRow[]; plan: number | null; evaluation: Evaluation; showLimit: boolean; cardName: string | null }) {
  return (
    <ul aria-live="polite" aria-label={invoicesTitle(cardName)} className="mt-3 space-y-1.5 border-t border-outline-variant/20 pt-2 text-sm">
      <li className={`${TH} list-none`}>{invoicesTitle(cardName)}</li>
      {rows.map((row) => {
        const cents = plan === null ? row.baseCents : row.planCents[plan];
        return (
          <li key={row.closingDate} className="flex items-baseline justify-between gap-2">
            <span className="text-on-surface-variant">Fatura {shortDate(row.closingDate)} · vence {shortDate(row.dueDate)}</span>
            <span className="text-right tabular-nums">
              {formatBRL(cents)}
              {plan !== null && <InvoiceDelta cents={cents - row.baseCents} />}
            </span>
          </li>
        );
      })}
      {showLimit && (
        <li className="flex items-baseline justify-between gap-2">
          <span className="text-on-surface-variant">Limite comprometido</span>
          <span className={`tabular-nums ${overLimit(evaluation) ? "text-error" : ""}`}>{limitText(evaluation)}</span>
        </li>
      )}
    </ul>
  );
}

// --- célula: forma de pagar e data (DD8) -------------------------------------------------------------------

function CellEditor({
  item,
  cell,
  label,
  hasCard,
  onSave,
  inline = false,
}: {
  item: ScenarioItem;
  cell: Cell;
  label: string;
  hasCard: boolean;
  onSave: (cell: Cell) => void;
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(cell);
  const forms = formsFor(item.type).filter((f) => hasCard || f === "conta" || f === cell.pay);

  return (
    <div className={inline ? "text-right" : "inline-block text-right"} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button
        type="button"
        aria-label={`Forma de pagar de ${label}`}
        aria-expanded={open}
        onClick={() => {
          setDraft(cell);
          setOpen(!open);
        }}
        className="min-h-11 rounded-lg px-2.5 text-body-sm font-medium text-on-surface underline decoration-outline-variant decoration-dotted underline-offset-4 hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-primary"
      >
        {payLabel(cell.pay, item.type)}, dia {shortDate(cell.date)}
      </button>
      {open && (
        <div className={`${inline ? "mt-2" : "absolute right-3 z-20 mt-1"} w-60 space-y-2.5 rounded-xl bg-surface-container-high p-3 text-left shadow-2xl`}>
          <label className="block text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
            Forma de pagar
            <select aria-label="Forma de pagar" value={draft.pay} onChange={(e) => setDraft({ ...draft, pay: e.target.value as Cell["pay"] })} className="input mt-1 min-h-11">
              {forms.map((f) => (
                <option key={f} value={f}>{payLabel(f, item.type)}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
            Data
            <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className="input mt-1 min-h-11" />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost min-h-11">Cancelar</button>
            <button
              type="button"
              disabled={!draft.date}
              onClick={() => {
                setOpen(false);
                onSave(draft);
              }}
              className="btn btn-primary min-h-11"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// --- Sugerir -----------------------------------------------------------------------------------------------

type SuggestState = { status: "loading" } | { status: "error"; message: string } | { status: "done"; result: SuggestResult };

function SuggestPanel({
  state,
  scenario,
  onRetry,
  onClose,
  onUse,
}: {
  state: SuggestState;
  scenario: Scenario;
  onRetry: () => void;
  onClose: () => void;
  /** `replace` = índice do Plano que a sugestão substitui; undefined = nova coluna. */
  onUse: (cells: Cell[], replace?: number) => void;
}) {
  const full = scenario.plans.length >= MAX_PLANS;
  return (
    <section className={PANEL} aria-label="Melhores planos sugeridos">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-headline-md text-headline-md">Melhores planos</h2>
          <p className="text-xs text-on-surface-variant">
            O ranking também considera os compromissos que vencem depois dos 6 meses; os números abaixo são os reais. Nada é aplicado sozinho.
          </p>
        </div>
        <button type="button" aria-label="Fechar sugestões" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-high">
          <span aria-hidden className={icon}>close</span>
        </button>
      </div>

      {state.status === "loading" && (
        <div role="status" aria-busy="true" className="space-y-2">
          <span className="sr-only">Procurando…</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 rounded-lg bg-surface-container-highest/60 motion-safe:animate-pulse" />
          ))}
        </div>
      )}

      {state.status === "error" && (
        <div role="alert" className="space-y-2">
          <p className="error">Não foi possível simular. {state.message}</p>
          <button type="button" onClick={onRetry} className={SECONDARY}>Tentar de novo</button>
        </div>
      )}

      {state.status === "done" && state.result.noOptions.length > 0 && (
        <p role="status" className="text-body-sm text-tertiary">
          Nenhuma opção até essa data para: {state.result.noOptions.join(", ")}. Afrouxe a trava do item.
        </p>
      )}

      {state.status === "done" && state.result.noOptions.length === 0 && (
        <ol className="space-y-3">
          {state.result.suggestions.map((s, n) => (
            <li key={n} className="rounded-xl border border-outline-variant/20 bg-surface-container-low p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold">Sugestão {n + 1}</p>
                  {scenario.items.map((item, i) => (
                    <p key={i} className="text-body-sm text-on-surface-variant">
                      {item.name}: {payLabel(s.cells[i].pay, item.type)}, dia {shortDate(s.cells[i].date)}
                    </p>
                  ))}
                  <p className="pt-1 text-xs text-on-surface-variant">{s.reason}</p>
                  {s.invoice && (
                    <p className="text-xs text-on-surface-variant">
                      Fatura de {shortDate(s.invoice.closingDate)} (vence {shortDate(s.invoice.dueDate)}): {formatBRL(s.invoice.totalCents)}
                    </p>
                  )}
                </div>
                <div className="text-right text-sm tabular-nums">
                  <p className={s.evaluation.lowestCents < 0 ? "text-error" : ""}>Menor saldo <Money cents={s.evaluation.lowestCents} /></p>
                  <p className="text-xs text-on-surface-variant">Pode gastar/dia <Money cents={s.evaluation.perDayCents} /></p>
                </div>
              </div>
              <div className="mt-3">
                {full ? (
                  <select
                    aria-label={`Substituir qual Plano pela Sugestão ${n + 1}`}
                    value=""
                    onChange={(e) => e.target.value !== "" && onUse(s.cells, Number(e.target.value))}
                    className="min-h-11 rounded-lg border border-outline-variant/40 bg-surface-container-low px-2.5 text-body-sm"
                  >
                    <option value="">Usar como Plano… (substituir qual?)</option>
                    {scenario.plans.map((_, p) => (
                      <option key={p} value={p}>Substituir {planLabel(p)}</option>
                    ))}
                  </select>
                ) : (
                  <button type="button" onClick={() => onUse(s.cells)} className={SECONDARY}>Usar como Plano</button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// --- Aplicar -----------------------------------------------------------------------------------------------

function ApplyDialog({ scenario, plan, onCancel }: { scenario: Scenario; plan: number; onCancel: () => void }) {
  const [state, action, pending] = useActionState(applyPlanAction, undefined);
  const uncategorized = scenario.items.filter((i) => i.categoryId === null).length;
  const n = scenario.items.length;
  const description = [
    `Cria ${n} ${n === 1 ? "item" : "itens"} de verdade, como o ${planLabel(plan)} mostra. Fora do cartão ficam Previstos; compras no cartão entram Efetivadas na Fatura.`,
    uncategorized > 0 ? `${uncategorized} ${uncategorized === 1 ? "item ficará" : "itens ficarão"} sem categoria.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <ConfirmDialog label={`Aplicar ${planLabel(plan)}`} title={`Aplicar o ${planLabel(plan)}?`} subtitle="Grava lançamentos reais" description={description} onCancel={onCancel}>
      <form action={action}>
        <input type="hidden" name="c" value={encodeScenario(scenario)} />
        <input type="hidden" name="plan" value={plan} />
        {state?.error && <p role="alert" className="error mb-2">{state.error}</p>}
        <button type="submit" disabled={pending || n === 0} className="btn btn-primary">{pending ? "Aplicando…" : "Aplicar"}</button>
      </form>
    </ConfirmDialog>
  );
}
