// Simulador de compras. Aplica o Cenário numa CÓPIA em memória do banco e lê o resultado com a mesma
// projeção do Resumo; o banco real nunca é escrito aqui. Duas funções públicas fazem o trabalho:
// `evaluateScenario` (um Plano ou a base "sem comprar") e `suggestPlans` (busca dos melhores Planos).

import Database from "better-sqlite3";
import { closingDateFor } from "./cards";
import { dailyAllowance } from "./daily-allowance";
import type { Db } from "./db/connection";
import { formatDateBR, monthBounds, shiftMonth } from "./dates";
import { addDays, dailyBalances, lowestBalance, type DayBalance } from "./projection";
import { addMonthsClamped } from "./recurrence";
import { favoritesFirst } from "./account-options";
import { getAccount, isCard, isSpendable, listAccounts, type AccountWithBalance } from "./repos/accounts";
import { createInstallmentPurchase } from "./repos/installments";
import { createRecurrence } from "./repos/recurrences";
import { loadSchedule } from "./repos/schedule";
import { createTransaction } from "./repos/transactions";
import { formatBRL } from "./money";
import {
  installmentsOf,
  isCardForm,
  type Cell,
  type PayForm,
  type Scenario,
  type ScenarioItem,
} from "./scenario";

/** Horizonte da Simulação: de hoje ao último dia do 6º mês, como a tira de meses do Resumo. */
export const WINDOW_MONTHS = 6;
/** Quanto depois da janela o "Sugerir" olha, para contar o que vence depois dela (parcelas e Faturas). */
const FAR_DAYS = 210;
/** Melhores combinações parciais mantidas por item. Acima disso a busca vira aproximada (o número exibido continua real). */
const BEAM = 2000;
export const SUGGESTIONS = 3;

export const windowEnd = (today: string): string => monthBounds(shiftMonth(today.slice(0, 7), WINDOW_MONTHS - 1)).to;

// --- clone -----------------------------------------------------------------------------------------------

/**
 * Cópia em memória do banco, com chaves estrangeiras ligadas. O `serialize()` de um banco em WAL devolve o
 * cabeçalho em modo WAL (bytes 18 e 19 = 2), que não abre em memória (SQLITE_CANTOPEN): trocar os dois por 1
 * (modo legado) basta, porque `serialize()` já incorpora o WAL. Quem chama fecha a cópia.
 */
export function cloneDb(db: Db): Db {
  const buffer = db.serialize();
  buffer[18] = 1;
  buffer[19] = 1;
  const copy = new Database(buffer);
  copy.pragma("foreign_keys = ON");
  return copy;
}

function withClone<T>(db: Db, fn: (copy: Db) => T): T {
  const copy = cloneDb(db);
  try {
    return fn(copy);
  } finally {
    copy.close();
  }
}

// --- contexto --------------------------------------------------------------------------------------------

export type UsableCard = {
  id: number;
  name: string;
  closingDay: number;
  dueDay: number;
  creditLimitCents: number | null;
  /** Dívida atual no cartão (compras efetivadas ainda não pagas), em centavos positivos. */
  debtCents: number;
};

export type SimContext = { accountId: number; cardId: number | null; today: string };

export type SimChoices = {
  accounts: AccountWithBalance[];
  cards: (UsableCard & { favorite: boolean })[];
  ctx: SimContext;
};

/**
 * Conta que paga à vista e cartão do Cenário. Só contas do dia a dia (as mesmas do Resumo); cartão sem
 * fechamento, vencimento ou conta pagadora é ignorado. Escolha ausente ou inválida cai na primeira favorita.
 */
export function resolveChoices(db: Db, scenario: Pick<Scenario, "accountId" | "cardId">, today: string): SimChoices {
  const all = listAccounts(db);
  const accounts = favoritesFirst(all.filter(isSpendable));
  const cards = favoritesFirst(all.filter(isCard)).flatMap((c) =>
    c.closingDay !== null && c.dueDay !== null && c.payAccountId !== null
      ? [
          {
            id: c.id,
            name: c.name,
            closingDay: c.closingDay,
            dueDay: c.dueDay,
            creditLimitCents: c.creditLimitCents,
            debtCents: Math.max(-c.balanceCents, 0),
            favorite: c.favorite,
          },
        ]
      : [],
  );
  const account = accounts.find((a) => a.id === scenario.accountId) ?? accounts[0];
  if (!account) throw new Error("Cadastre uma conta do dia a dia para simular.");
  const card = cards.find((c) => c.id === scenario.cardId) ?? cards[0];
  return { accounts, cards, ctx: { accountId: account.id, cardId: card?.id ?? null, today } };
}

// --- aplicar um item (Simulação e "Aplicar") -----------------------------------------------------------

/**
 * Cria os lançamentos reais de um item num banco. Fora do cartão tudo fica Previsto (planejar não é comprar);
 * no cartão vale o ADR 0004 (compra Efetivada, recorrência Prevista). É a mesma função da Simulação e do
 * "Aplicar", então os dois dão a mesma projeção.
 */
export function applyItem(db: Db, item: ScenarioItem, cell: Cell, ctx: SimContext): void {
  const onCard = isCardForm(cell.pay);
  const accountId = onCard ? ctx.cardId : ctx.accountId;
  if (accountId === null) throw new Error("Cadastre um cartão (com fechamento, vencimento e conta pagadora) para usar esta opção.");
  const common = { description: item.name, accountId, categoryId: item.categoryId };

  if (item.type === "mensal") {
    createRecurrence(db, { ...common, kind: "despesa", amountCents: item.amountCents, frequency: "mensal", startDate: cell.date, endDate: null });
  } else if (installmentsOf(cell.pay) > 1) {
    createInstallmentPurchase(db, {
      ...common,
      installments: installmentsOf(cell.pay),
      firstDate: cell.date,
      mode: "total",
      valueCents: item.amountCents,
      firstPaid: false,
      today: ctx.today,
    });
  } else {
    createTransaction(db, { ...common, kind: "despesa", status: "previsto", date: cell.date, amountCents: item.amountCents });
  }
}

/** Aplica um Plano no banco real, tudo ou nada. */
export function applyPlan(db: Db, scenario: Scenario, planIndex: number, ctx: SimContext): void {
  const plan = scenario.plans[planIndex];
  if (!plan) throw new Error("Plano não encontrado.");
  db.transaction(() => scenario.items.forEach((item, i) => applyItem(db, item, plan.cells[i], ctx)))();
}

// --- avaliar -----------------------------------------------------------------------------------------------

/** Fatura do cartão do Cenário: o total do ciclo (o que já estava lançado mais o que o Plano acrescenta). */
export type InvoiceView = { closingDate: string; dueDate: string; totalCents: number };

export type Evaluation = {
  /** Menor saldo de fim de dia em [hoje, fim do 6º mês] e o dia dele. */
  lowestCents: number;
  lowestDate: string;
  /** Primeiro dia da janela em que o saldo fica negativo; null se nunca. */
  firstNegative: string | null;
  /** "Pode gastar por dia", pela regra do Resumo (até o fim do mês corrente). */
  perDayCents: number;
  /** Saldo no último dia de cada um dos 6 meses. */
  monthEnds: { month: string; endCents: number }[];
  /** Faturas do cartão do Cenário que fecham até o fim da janela (a partir do ciclo de 31 dias atrás); vazio sem cartão. */
  invoices: InvoiceView[];
  /** Dívida do cartão (compras Efetivadas ainda não pagas, parcelas inclusas) e o limite dele; null sem cartão. */
  creditUsedCents: number | null;
  creditLimitCents: number | null;
};

type Simulated = Pick<Evaluation, "invoices" | "creditUsedCents" | "creditLimitCents"> & { days: DayBalance[] };

/** Saldo de fim de dia, faturas e limite do cartão de hoje até `to`, com `items` aplicados numa cópia do banco. */
function simulate(db: Db, ctx: SimContext, items: ScenarioItem[], cells: Cell[], to: string): Simulated {
  return withClone(db, (copy) => {
    items.forEach((item, i) => applyItem(copy, item, cells[i], ctx));
    const accounts = listAccounts(copy)
      .filter(isSpendable)
      .map((a) => ({ id: a.id, initialBalanceCents: a.initialBalanceCents }));
    // Mesmos argumentos do Resumo: as Faturas olham a agenda até ~400 dias.
    const invoicesTo = addDays(ctx.today, 400);
    const { transactions, invoicesByCard } = loadSchedule(copy, to, ctx.today, invoicesTo > to ? invoicesTo : to);
    const days = dailyBalances({ accounts, transactions, today: ctx.today, from: ctx.today, to });
    const card = ctx.cardId === null ? undefined : getAccount(copy, ctx.cardId);
    const end = windowEnd(ctx.today);
    // Quitadas entram também: uma compra simulada pode reabrir uma delas, e o "sem compra" precisa do total real.
    // A mais antiga que interessa é a do ciclo de 31 dias atrás (a data mais antiga que um item aceita).
    const oldest = card?.closingDay != null ? closingDateFor(addDays(ctx.today, -31), card.closingDay) : "";
    const invoices = (card ? (invoicesByCard.get(card.id) ?? []) : [])
      .filter((i) => i.closingDate >= oldest && i.closingDate <= end)
      .map((i) => ({ closingDate: i.closingDate, dueDate: i.dueDate, totalCents: i.totalCents }));
    return {
      days,
      invoices,
      creditUsedCents: card ? Math.max(-card.balanceCents, 0) : null,
      creditLimitCents: card?.creditLimitCents ?? null,
    };
  });
}

/** Saldo de fim de dia de hoje até `to`, com `items` aplicados numa cópia do banco. */
export const simulateDays = (db: Db, ctx: SimContext, items: ScenarioItem[], cells: Cell[], to: string): DayBalance[] =>
  simulate(db, ctx, items, cells, to).days;

function summarize(sim: Simulated, today: string): Evaluation {
  const end = windowEnd(today);
  const window = sim.days.filter((d) => d.date <= end);
  const low = lowestBalance(window)!;
  const byDate = new Map(window.map((d) => [d.date, d.endBalanceCents]));
  const month = today.slice(0, 7);
  return {
    lowestCents: low.endBalanceCents,
    lowestDate: low.date,
    firstNegative: window.find((d) => d.endBalanceCents < 0)?.date ?? null,
    perDayCents: dailyAllowance(window, monthBounds(month).to)?.perDayCents ?? 0,
    monthEnds: Array.from({ length: WINDOW_MONTHS }, (_, n) => {
      const m = shiftMonth(month, n);
      return { month: m, endCents: byDate.get(monthBounds(m).to)! };
    }),
    invoices: sim.invoices,
    creditUsedCents: sim.creditUsedCents,
    creditLimitCents: sim.creditLimitCents,
  };
}

/** Avalia um Plano (`planIndex`) do Cenário, ou a base "sem comprar" (`null`). */
export function evaluateScenario(db: Db, scenario: Scenario, planIndex: number | null, ctx: SimContext): Evaluation {
  const cells = planIndex === null ? [] : scenario.plans[planIndex].cells;
  const items = planIndex === null ? [] : scenario.items;
  return summarize(simulate(db, ctx, items, cells, windowEnd(ctx.today)), ctx.today);
}

export type InvoiceRow = { closingDate: string; dueDate: string; baseCents: number; planCents: number[] };

/**
 * Faturas que algum Plano muda em relação a "Sem compra", da mais antiga para a mais nova (no máximo `max`).
 * Fatura que o Plano não tem vale 0 naquela coluna.
 */
export function invoiceRows(base: Evaluation, plans: Evaluation[], max = 6): InvoiceRow[] {
  const due = new Map<string, string>();
  for (const e of [base, ...plans]) for (const i of e.invoices) due.set(i.closingDate, i.dueDate);
  const total = (e: Evaluation, closing: string) => e.invoices.find((i) => i.closingDate === closing)?.totalCents ?? 0;
  return [...due]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([closingDate, dueDate]) => ({ closingDate, dueDate, baseCents: total(base, closingDate), planCents: plans.map((p) => total(p, closingDate)) }))
    .filter((r) => r.planCents.some((c) => c !== r.baseCents))
    .slice(0, max);
}

// --- opções de cada item (gerador do "Sugerir") ------------------------------------------------------------

/** Recebimentos previstos (Receita Prevista em conta do dia a dia) de hoje até o fim da janela, em ordem. */
function upcomingIncomeDates(db: Db, today: string): string[] {
  return withClone(db, (copy) => {
    const dates = loadSchedule(copy, windowEnd(today), today)
      .transactions.filter((t) => t.kind === "receita" && t.status === "previsto" && t.date >= today && isSpendable({ kind: t.accountKind }))
      .map((t) => t.date);
    return [...new Set(dates)].sort();
  });
}

/**
 * Datas candidatas (no máximo 4): hoje, o dia seguinte ao próximo fechamento do cartão e o dia seguinte às
 * 2 próximas Receitas previstas. A trava "até a data" só filtra; não acrescenta data.
 */
function candidateDates(today: string, card: UsableCard | undefined, incomes: string[]): string[] {
  const dates = [today, ...(card ? [addDays(closingDateFor(today, card.closingDay), 1)] : []), ...incomes.slice(0, 2).map((d) => addDays(d, 1))];
  return [...new Set(dates)].sort();
}

/** Opções de um item: até 20 para compra única, 4 para mensal; já respeitam as travas do item e o limite do cartão. */
export function optionsFor(item: ScenarioItem, ctx: SimContext, card: UsableCard | undefined, incomes: string[]): Cell[] {
  const keepDate = (d: string) => item.until === null || d <= item.until;
  const fitsLimit = (cardTotal: number) => card?.creditLimitCents == null || card.debtCents + cardTotal <= card.creditLimitCents;
  const allowAccount = item.allow !== "cartao";
  const allowCard = item.allow !== "conta" && card !== undefined && fitsLimit(item.amountCents);
  const out: Cell[] = [];

  if (item.type === "mensal") {
    const starts = [item.date, addMonthsClamped(item.date, 1)].filter(keepDate);
    for (const date of starts) {
      if (allowAccount) out.push({ pay: "conta", date });
      if (allowCard) out.push({ pay: "c1", date });
    }
    return out;
  }

  const dates = candidateDates(ctx.today, card, incomes).filter(keepDate);
  if (allowAccount) for (const date of dates) out.push({ pay: "conta", date });
  if (allowCard) {
    const forms: PayForm[] = ["c1", "c2", "c3", "c6"];
    // Datas na mesma Fatura dão o mesmo resultado: fica a primeira de cada ciclo.
    const seen = new Set<string>();
    const cardDates = dates.filter((d) => {
      const cycle = closingDateFor(d, card.closingDay);
      if (seen.has(cycle)) return false;
      seen.add(cycle);
      return true;
    });
    for (const pay of forms) for (const date of cardDates) out.push({ pay, date });
  }
  return out;
}

// --- "Sugerir" -----------------------------------------------------------------------------------------------

export type Suggestion = {
  cells: Cell[];
  /** Números reais, de uma Simulação do Plano inteiro (não da soma usada para ranquear). */
  evaluation: Evaluation;
  reason: string;
  /** A fatura mais cara entre as que o Plano muda; null se ele não toca em nenhuma (tudo na conta). */
  invoice: InvoiceView | null;
};

export type SuggestResult = {
  /** Nomes dos itens sem nenhuma opção (travas apertadas demais); vazio se a busca rodou. */
  noOptions: string[];
  suggestions: Suggestion[];
};

/** Variação diária de saldo que um item, com uma opção, causa sobre a base (a Simulação sozinha menos a base). */
export function deltaCurve(db: Db, ctx: SimContext, item: ScenarioItem, cell: Cell, base: DayBalance[], to: string): number[] {
  const days = simulateDays(db, ctx, [item], [cell], to);
  return days.map((d, k) => d.endBalanceCents - base[k].endBalanceCents);
}

/**
 * Nota de ranking de uma curva combinada: o menor saldo da janela, contando como já vencido, no último dia
 * dela, tudo que o Plano faz pesar depois (parcelas e Faturas). Sem isso, "6x, o mais tarde possível" ganharia
 * sempre. Os números exibidos continuam sendo os reais.
 */
export function rankScore(base: number[], sum: number[], windowLen: number, extra?: number[]): number {
  const at = (k: number) => sum[k] + (extra ? extra[k] : 0);
  let min = Infinity;
  for (let k = 0; k < windowLen - 1; k++) min = Math.min(min, base[k] + at(k));
  return Math.min(min, base[windowLen - 1] + at(sum.length - 1));
}

/** Mesma regra de `dailyAllowance`, direto sobre os saldos (a busca testa até 1.600 combinações). */
function allowanceOf(values: number[], count: number): number {
  const low = Math.min(...values.slice(0, count));
  return low > 0 ? Math.floor(low / count) : 0;
}

export function suggestPlans(db: Db, scenario: Scenario, choices: SimChoices): SuggestResult {
  const { ctx } = choices;
  const card = choices.cards.find((c) => c.id === ctx.cardId);
  const incomes = upcomingIncomeDates(db, ctx.today);
  const options = scenario.items.map((item) => optionsFor(item, ctx, card, incomes));
  const noOptions = scenario.items.filter((_, i) => options[i].length === 0).map((i) => i.name);
  if (scenario.items.length === 0 || noOptions.length > 0) return { noOptions, suggestions: [] };

  const far = addDays(windowEnd(ctx.today), FAR_DAYS);
  const base = simulateDays(db, ctx, [], [], far);
  const baseBalances = base.map((d) => d.endBalanceCents);
  const windowLen = base.filter((d) => d.date <= windowEnd(ctx.today)).length;
  const monthLen = base.filter((d) => d.date <= monthBounds(ctx.today.slice(0, 7)).to).length;

  // Cada opção de cada item é avaliada sozinha; o saldo é aditivo, então as curvas se somam em memória.
  const curves = scenario.items.map((item, i) => options[i].map((cell) => deltaCurve(db, ctx, item, cell, base, far)));

  type Combo = { picks: number[]; sum: number[] };
  let partials: Combo[] = [{ picks: [], sum: new Array<number>(base.length).fill(0) }];
  for (let i = 0; i < scenario.items.length; i++) {
    // Pontua sem alocar uma curva por candidata; só as que ficam entre as melhores viram curva.
    const candidates = partials.flatMap((p, pi) => curves[i].map((curve, o) => ({ pi, o, score: rankScore(baseBalances, p.sum, windowLen, curve) })));
    candidates.sort((x, y) => y.score - x.score);
    partials = candidates.slice(0, BEAM).map(({ pi, o }) => ({
      picks: [...partials[pi].picks, o],
      sum: partials[pi].sum.map((v, k) => v + curves[i][o][k]),
    }));
  }

  const ranked = partials
    .map((p) => ({ ...p, score: rankScore(baseBalances, p.sum, windowLen), perDay: allowanceOf(p.sum.map((v, k) => baseBalances[k] + v), monthLen) }))
    .sort((a, b) => b.score - a.score || b.perDay - a.perDay);

  // O limite do cartão vale para o Plano inteiro: dois itens que cabem sozinhos podem estourá-lo juntos.
  const limit = card?.creditLimitCents == null ? Infinity : card.creditLimitCents - card.debtCents;
  const cardTotal = (picks: number[]) => picks.reduce((s, o, i) => s + (isCardForm(options[i][o].pay) ? scenario.items[i].amountCents : 0), 0);

  // Planos distintos: sem curvas idênticas.
  const seen = new Set<string>();
  const top: typeof ranked = [];
  for (const r of ranked) {
    if (cardTotal(r.picks) > limit) continue;
    const key = r.sum.join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    top.push(r);
    if (top.length === SUGGESTIONS) break;
  }

  // Reavaliação conjunta: o número mostrado é o real, mesmo onde a soma não é exata (Fatura parcialmente paga).
  const baseEvaluation = summarize(simulate(db, ctx, [], [], windowEnd(ctx.today)), ctx.today);
  const suggestions = top.map((r) => {
    const cells = r.picks.map((o, i) => options[i][o]);
    const evaluation = summarize(simulate(db, ctx, scenario.items, cells, windowEnd(ctx.today)), ctx.today);
    const firstHit = r.sum.findIndex((v, k) => k < windowLen && v < 0);
    const worst = invoiceRows(baseEvaluation, [evaluation], Infinity).reduce<InvoiceRow | null>((m, row) => (m === null || row.planCents[0] > m.planCents[0] ? row : m), null);
    return {
      cells,
      evaluation,
      reason: reasonFor(evaluation, firstHit < 0 ? null : base[firstHit].date),
      invoice: worst && { closingDate: worst.closingDate, dueDate: worst.dueDate, totalCents: worst.planCents[0] },
    };
  });
  return { noOptions: [], suggestions };
}

const shortDate = (iso: string) => formatDateBR(iso).slice(0, 5);

function reasonFor(e: Evaluation, firstWeighs: string | null): string {
  const when = firstWeighs === null ? "Não pesa no saldo dentro dos 6 meses" : `Só começa a pesar no saldo em ${shortDate(firstWeighs)}`;
  const outcome = e.firstNegative === null ? `menor saldo ${formatBRL(e.lowestCents)}` : `o saldo fica negativo em ${shortDate(e.firstNegative)}`;
  return `${when}; ${outcome}.`;
}
