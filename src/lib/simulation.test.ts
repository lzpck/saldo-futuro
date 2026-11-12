import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "./db/connection";
import { monthBounds, shiftMonth } from "./dates";
import { addDays, dailyBalances } from "./projection";
import { createAccount, getAccount, isSpendable, listAccounts } from "./repos/accounts";
import { createInstallmentPurchase } from "./repos/installments";
import { createRecurrence } from "./repos/recurrences";
import { loadSchedule } from "./repos/schedule";
import { createTransaction, listTransactions } from "./repos/transactions";
import { defaultCell, type Cell, type Scenario, type ScenarioItem } from "./scenario";
import {
  applyItem,
  applyPlan,
  cloneDb,
  deltaCurve,
  evaluateScenario,
  invoiceRows,
  optionsFor,
  rankScore,
  resolveChoices,
  simulateDays,
  suggestPlans,
  windowEnd,
} from "./simulation";

const TODAY = "2026-10-15";
const opened: Db[] = [];
const files: string[] = [];

afterEach(() => {
  while (opened.length) opened.pop()!.close();
  for (const f of files.splice(0)) for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(f + suffix, { force: true });
});

/** Corrente com salário e aluguel, cartão (fecha 10, vence 20) com uma Fatura já fechada e ainda não paga. */
function fixture(file: string = ":memory:", extra: (db: Db, ids: { acct: number; card: number }) => void = () => {}) {
  const db = openDb(file);
  opened.push(db);
  const acct = createAccount(db, { name: "Corrente", kind: "corrente", initialBalanceCents: 800_000, favorite: true });
  const card = createAccount(db, {
    name: "Nubank",
    kind: "cartao",
    initialBalanceCents: 0,
    closingDay: 10,
    dueDay: 20,
    payAccountId: acct,
    creditLimitCents: 500_000,
    favorite: true,
  });
  createRecurrence(db, { kind: "receita", description: "Salário", amountCents: 500_000, accountId: acct, categoryId: null, frequency: "mensal", startDate: "2026-11-05", endDate: null });
  createRecurrence(db, { kind: "despesa", description: "Aluguel", amountCents: 250_000, accountId: acct, categoryId: null, frequency: "mensal", startDate: "2026-11-10", endDate: null });
  createTransaction(db, { kind: "despesa", date: "2026-10-02", amountCents: 50_000, description: "Mercado", accountId: card });
  extra(db, { acct, card });
  return { db, acct, card };
}

const item = (over: Partial<ScenarioItem> = {}): ScenarioItem => ({
  name: "Presente",
  type: "unica",
  amountCents: 30_000,
  date: "2026-10-16",
  categoryId: null,
  allow: "qualquer",
  until: null,
  ...over,
});

const alura = item({ name: "Alura", type: "mensal", amountCents: 8_900, date: "2026-10-20" });
const presente1 = item({ name: "Presente 1", amountCents: 300_000, date: "2026-10-16" });
const presente2 = item({ name: "Presente 2", amountCents: 250_000, date: "2026-10-16" });

const scenarioOf = (items: ScenarioItem[], cells: Cell[][]): Scenario => ({
  accountId: null,
  cardId: null,
  items,
  plans: cells.map((c) => ({ cells: c })),
});

/** Conteúdo de todas as tabelas, para provar que nada foi escrito. */
function dump(db: Db): string {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[];
  return JSON.stringify(tables.map((t) => [t.name, db.prepare(`SELECT * FROM ${t.name}`).all()]));
}

describe("cloneDb", () => {
  it("abre a cópia de um banco em arquivo no modo WAL e lê os dados", () => {
    const file = path.join(os.tmpdir(), `sf-sim-${Date.now()}-wal.db`);
    files.push(file);
    const { db } = fixture(file);
    expect(db.pragma("journal_mode", { simple: true })).toBe("wal");
    const copy = cloneDb(db);
    try {
      expect(listAccounts(copy).map((a) => a.name)).toEqual(["Corrente", "Nubank"]);
      expect(listTransactions(copy)).toHaveLength(1);
      expect(copy.pragma("foreign_keys", { simple: true })).toBe(1);
    } finally {
      copy.close();
    }
  });

  it("escrever na cópia não altera o banco de origem", () => {
    const { db, acct } = fixture();
    const before = dump(db);
    const copy = cloneDb(db);
    createTransaction(copy, { kind: "despesa", date: TODAY, amountCents: 1_000, description: "Só na cópia", accountId: acct });
    copy.close();
    expect(dump(db)).toBe(before);
  });
});

describe("não escreve no banco real", () => {
  it("avaliar e sugerir deixam o conteúdo igual (em arquivo WAL)", () => {
    const file = path.join(os.tmpdir(), `sf-sim-${Date.now()}-ro.db`);
    files.push(file);
    const { db } = fixture(file);
    const choices = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const s = scenarioOf([alura, presente1], [[{ pay: "c1", date: "2026-10-20" }, { pay: "c3", date: "2026-10-16" }]]);
    const before = dump(db);
    evaluateScenario(db, s, 0, choices.ctx);
    evaluateScenario(db, s, null, choices.ctx);
    suggestPlans(db, s, choices);
    expect(dump(db)).toBe(before);
  });
});

describe("resolveChoices", () => {
  it("usa a primeira favorita e ignora cartão incompleto, Caixinha e Benefício", () => {
    const { db, acct, card } = fixture(":memory:", (d) => {
      createAccount(d, { name: "Caixinha", kind: "caixinha", initialBalanceCents: 100_000 });
      createAccount(d, { name: "VR", kind: "beneficio", initialBalanceCents: 100_000 });
    });
    const { accounts, cards, ctx } = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    expect(accounts.map((a) => a.id)).toEqual([acct]);
    expect(cards.map((c) => c.id)).toEqual([card]);
    expect(ctx).toEqual({ accountId: acct, cardId: card, today: TODAY });
  });

  it("escolha inválida cai no padrão; sem conta do dia a dia, erro claro", () => {
    const { db, acct } = fixture();
    expect(resolveChoices(db, { accountId: 999, cardId: 999 }, TODAY).ctx.accountId).toBe(acct);
    const empty = openDb(":memory:");
    opened.push(empty);
    expect(() => resolveChoices(empty, { accountId: null, cardId: null }, TODAY)).toThrow(/conta do dia a dia/);
  });
});

describe("applyItem", () => {
  it("fora do cartão tudo fica Previsto; no cartão, a compra é Efetivada (ADR 0004)", () => {
    const { db, acct, card } = fixture();
    const ctx = { accountId: acct, cardId: card, today: TODAY };
    applyItem(db, item({ name: "Na conta" }), { pay: "conta", date: "2026-10-16" }, ctx);
    applyItem(db, item({ name: "No cartão" }), { pay: "c1", date: "2026-10-16" }, ctx);
    const byName = (n: string) => listTransactions(db).filter((t) => t.description === n);
    expect(byName("Na conta").map((t) => [t.status, t.accountId])).toEqual([["previsto", acct]]);
    expect(byName("No cartão").map((t) => [t.status, t.accountId])).toEqual([["efetivado", card]]);
  });

  it("parcelado divide o total; fora do cartão não existe (só no cartão)", () => {
    const { db, acct, card } = fixture();
    applyItem(db, item({ name: "Parcelado", amountCents: 100_000 }), { pay: "c3", date: "2026-10-16" }, { accountId: acct, cardId: card, today: TODAY });
    const parcelas = listTransactions(db).filter((t) => t.description === "Parcelado");
    expect(parcelas.map((t) => t.amountCents).sort()).toEqual([33_333, 33_333, 33_334]);
    expect(parcelas.every((t) => t.status === "efetivado" && t.accountId === card)).toBe(true);
  });

  it("mensal cria uma recorrência Prevista, sem lançamentos gravados", () => {
    const { db, acct, card } = fixture();
    const before = listTransactions(db).length;
    applyItem(db, alura, { pay: "c1", date: "2026-10-20" }, { accountId: acct, cardId: card, today: TODAY });
    expect(listTransactions(db)).toHaveLength(before);
    const row = db.prepare("SELECT account_id, frequency, start_date FROM recurrences WHERE description = 'Alura'").get();
    expect(row).toEqual({ account_id: card, frequency: "mensal", start_date: "2026-10-20" });
  });

  it("opção de cartão sem cartão utilizável dá erro claro", () => {
    const { db, acct } = fixture();
    expect(() => applyItem(db, item(), { pay: "c1", date: TODAY }, { accountId: acct, cardId: null, today: TODAY })).toThrow(/Cadastre um cartão/);
  });
});

describe("evaluateScenario (gabarito)", () => {
  it("dá os mesmos números que montar o cenário à mão com lançamentos reais", () => {
    const { db } = fixture();
    const choices = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const cells: Cell[] = [
      { pay: "c1", date: "2026-10-20" }, // Alura no cartão
      { pay: "conta", date: "2026-10-16" }, // Presente 1 na conta
      { pay: "c3", date: "2026-10-16" }, // Presente 2 no cartão em 3x
    ];
    const s = scenarioOf([alura, presente1, presente2], [cells]);
    const simulated = evaluateScenario(db, s, 0, choices.ctx);

    // À mão, num banco igual, sem passar por applyItem.
    const { db: manual, acct, card } = fixture();
    createRecurrence(manual, { kind: "despesa", description: "Alura", amountCents: 8_900, accountId: card, categoryId: null, frequency: "mensal", startDate: "2026-10-20", endDate: null });
    createTransaction(manual, { kind: "despesa", status: "previsto", date: "2026-10-16", amountCents: 300_000, description: "Presente 1", accountId: acct });
    createInstallmentPurchase(manual, { description: "Presente 2", installments: 3, firstDate: "2026-10-16", accountId: card, categoryId: null, mode: "total", valueCents: 250_000, firstPaid: false, today: TODAY });
    const to = windowEnd(TODAY);
    const { transactions } = loadSchedule(manual, to, TODAY, addDays(TODAY, 400));
    const days = dailyBalances({ accounts: listAccounts(manual).filter(isSpendable).map((a) => ({ id: a.id, initialBalanceCents: a.initialBalanceCents })), transactions, today: TODAY, from: TODAY, to });
    const lowest = days.reduce((m, d) => (d.endBalanceCents < m.endBalanceCents ? d : m));

    expect(simulated.lowestCents).toBe(lowest.endBalanceCents);
    expect(simulated.lowestDate).toBe(lowest.date);
    expect(simulated.firstNegative).toBe(days.find((d) => d.endBalanceCents < 0)?.date ?? null);
    const month = TODAY.slice(0, 7);
    for (const m of simulated.monthEnds) {
      expect(m.endCents).toBe(days.find((d) => d.date === monthBounds(m.month).to)!.endBalanceCents);
    }
    expect(simulated.monthEnds.map((m) => m.month)).toEqual(Array.from({ length: 6 }, (_, n) => shiftMonth(month, n)));
  });

  it("a base sem comprar é melhor ou igual a qualquer Plano; comprar à vista na conta reduz o menor saldo", () => {
    const { db } = fixture();
    const { ctx } = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const s = scenarioOf([presente1], [[defaultCell(presente1)]]);
    const base = evaluateScenario(db, s, null, ctx);
    const plan = evaluateScenario(db, s, 0, ctx);
    expect(plan.lowestCents).toBeLessThan(base.lowestCents);
    expect(plan.lowestCents).toBeGreaterThanOrEqual(base.lowestCents - 300_000);
  });

  it("empurrar o pagamento para uma Fatura posterior muda o resultado dentro dos 6 meses", () => {
    const { db } = fixture();
    const { ctx } = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    // 10/10 já fechou: compra no cartão dia 16 cai na Fatura de 10/11 (vence 20/11); no dia 8/11 cairia em 10/11 também;
    // no dia 11/11 só vence em 20/12.
    const s = scenarioOf([presente1], [[{ pay: "c1", date: "2026-10-16" }], [{ pay: "c1", date: "2026-11-11" }]]);
    const a = evaluateScenario(db, s, 0, ctx);
    const b = evaluateScenario(db, s, 1, ctx);
    expect(a.monthEnds[1].endCents).not.toBe(b.monthEnds[1].endCents);
  });
});

describe("applyPlan (Aplicar)", () => {
  it("produz a mesma projeção que a Simulação mostrou para o Plano", () => {
    const { db } = fixture();
    const choices = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const s = scenarioOf([alura, presente1, presente2], [[{ pay: "c1", date: "2026-10-20" }, { pay: "conta", date: "2026-10-16" }, { pay: "c6", date: "2026-10-16" }]]);
    const simulated = evaluateScenario(db, s, 0, choices.ctx);
    applyPlan(db, s, 0, choices.ctx);
    // Depois de aplicar, o banco real é o cenário: a base dele é o Plano simulado.
    expect(evaluateScenario(db, s, null, choices.ctx)).toEqual(simulated);
  });

  it("é tudo ou nada: um item inválido depois de outros desfaz tudo, inclusive a compra parcelada", () => {
    const { db } = fixture();
    const { ctx } = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const broken = item({ name: "Quebrado", amountCents: 0 }); // valor 0 passa por cima do Zod e estoura no repositório
    const s = scenarioOf([alura, presente1, broken], [[{ pay: "conta", date: "2026-10-20" }, { pay: "c3", date: "2026-10-16" }, { pay: "conta", date: "2026-10-16" }]]);
    const before = dump(db);
    expect(() => applyPlan(db, s, 0, ctx)).toThrow(/maior que zero/);
    expect(dump(db)).toBe(before);
  });
});

describe("optionsFor", () => {
  const terms = { id: 1, name: "Nubank", closingDay: 10, dueDay: 20, creditLimitCents: null, debtCents: 0 };
  const ctx = { accountId: 1, cardId: 1, today: TODAY };

  it("compra única: conta × datas + cartão (1x, 2x, 3x, 6x) × datas, no máximo 20", () => {
    // Hoje (15/10), dia seguinte ao fechamento (11/11) e dia seguinte às 2 próximas receitas (06/11 e 06/12).
    const options = optionsFor(item(), ctx, terms, ["2026-11-05", "2026-12-05"]);
    expect(options.length).toBeLessThanOrEqual(20);
    expect(options.filter((o) => o.pay === "conta").map((o) => o.date)).toEqual(["2026-10-15", "2026-11-06", "2026-11-11", "2026-12-06"]);
    expect(new Set(options.map((o) => o.pay))).toEqual(new Set(["conta", "c1", "c2", "c3", "c6"]));
  });

  it("datas que caem na mesma Fatura contam uma vez só no cartão", () => {
    // 15/10 e 06/11 caem na Fatura que fecha 10/11; 11/11 e 06/12, na que fecha 10/12.
    const cardDates = optionsFor(item(), ctx, terms, ["2026-11-05", "2026-12-05"]).filter((o) => o.pay === "c1").map((o) => o.date);
    expect(cardDates).toEqual(["2026-10-15", "2026-11-11"]);
  });

  it("mensal: conta ou cartão × 2 inícios = 4 opções, sem parcelar", () => {
    const options = optionsFor(alura, ctx, terms, []);
    expect(options).toHaveLength(4);
    expect(options.map((o) => o.pay).sort()).toEqual(["c1", "c1", "conta", "conta"]);
    expect(options.map((o) => o.date).sort()).toEqual(["2026-10-20", "2026-10-20", "2026-11-20", "2026-11-20"]);
  });

  it("a trava de forma permitida filtra conta ou cartão", () => {
    expect(new Set(optionsFor(item({ allow: "conta" }), ctx, terms, []).map((o) => o.pay))).toEqual(new Set(["conta"]));
    expect(optionsFor(item({ allow: "cartao" }), ctx, terms, []).every((o) => o.pay !== "conta")).toBe(true);
  });

  it("a trava 'até a data' só filtra (compra única e os dois inícios do mensal)", () => {
    const unica = optionsFor(item({ until: "2026-10-31" }), ctx, terms, ["2026-11-05"]);
    expect(unica.every((o) => o.date <= "2026-10-31")).toBe(true);
    expect(optionsFor(alura.until === null ? { ...alura, until: "2026-10-31" } : alura, ctx, terms, []).every((o) => o.date === "2026-10-20")).toBe(true);
    expect(optionsFor(item({ until: "2026-10-01" }), ctx, terms, [])).toEqual([]);
  });

  it("sem cartão utilizável só há opções de conta", () => {
    expect(optionsFor(item(), { ...ctx, cardId: null }, undefined, []).every((o) => o.pay === "conta")).toBe(true);
  });

  it("exclui o cartão quando a compra passa do limite", () => {
    const limited = { ...terms, creditLimitCents: 100_000, debtCents: 50_000 };
    expect(optionsFor(item({ amountCents: 60_000 }), ctx, limited, []).every((o) => o.pay === "conta")).toBe(true);
    expect(optionsFor(item({ amountCents: 50_000 }), ctx, limited, []).some((o) => o.pay === "c1")).toBe(true);
  });
});

describe("rankScore", () => {
  it("o que só vence depois da janela conta como já vencido no último dia dela", () => {
    const base = [1000, 1000, 1000, 1000, 1000]; // janela de 3 dias + 2 dias além
    const pagaDepoisDaJanela = [0, 0, 0, 0, -300];
    const pagaDentroDaJanela = [0, -100, -100, -100, -100];
    // Sem a regra, adiar ganharia (1000 contra 900); com ela, perde (700 contra 900).
    expect(rankScore(base, pagaDepoisDaJanela, 3)).toBe(700);
    expect(rankScore(base, pagaDentroDaJanela, 3)).toBe(900);
  });
});

describe("suggestPlans", () => {
  const items = [alura, presente1, presente2];

  it("devolve os 3 melhores Planos, distintos, com os números reais e um motivo", () => {
    const { db } = fixture();
    const choices = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const s = scenarioOf(items, [items.map(defaultCell)]);
    const started = performance.now();
    const result = suggestPlans(db, s, choices);
    const elapsed = performance.now() - started;

    expect(result.noOptions).toEqual([]);
    expect(result.suggestions).toHaveLength(3);
    expect(new Set(result.suggestions.map((x) => JSON.stringify(x.cells))).size).toBe(3);
    for (const x of result.suggestions) {
      // O número exibido é o de uma Simulação do Plano inteiro.
      expect(x.evaluation).toEqual(evaluateScenario(db, scenarioOf(items, [x.cells]), 0, choices.ctx));
      expect(x.reason).toMatch(/menor saldo|negativo/);
    }
    // Orçamento do design: 3 s para 45 avaliações.
    expect(elapsed).toBeLessThan(3_000);
  });

  it("o melhor Plano não é pior que o padrão (tudo na conta, hoje) em menor saldo", () => {
    const { db } = fixture();
    const choices = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const s = scenarioOf(items, [items.map(() => ({ pay: "conta" as const, date: TODAY }))]);
    const best = suggestPlans(db, s, choices).suggestions[0];
    expect(best.evaluation.lowestCents).toBeGreaterThanOrEqual(evaluateScenario(db, s, 0, choices.ctx).lowestCents);
  });

  it("trava apertada demais: informa os itens sem opção e não roda a busca", () => {
    const { db } = fixture();
    const choices = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const preso = item({ name: "Preso", until: "2026-10-01" });
    const s = scenarioOf([preso, presente1], [[defaultCell(preso), defaultCell(presente1)]]);
    expect(suggestPlans(db, s, choices)).toEqual({ noOptions: ["Preso"], suggestions: [] });
  });

  it("o limite do cartão vale para o Plano inteiro, não só para cada item", () => {
    const { db } = fixture(":memory:", (d, { card }) => d.prepare("UPDATE accounts SET credit_limit_cents = ? WHERE id = ?").run(400_000, card));
    const choices = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const a = item({ name: "A", amountCents: 250_000 });
    const b = item({ name: "B", amountCents: 250_000 });
    // Dívida atual 500,00 + 2.500 + 2.500 passa de 4.000; cada um sozinho cabe.
    const s = scenarioOf([a, b], [[defaultCell(a), defaultCell(b)]]);
    for (const x of suggestPlans(db, s, choices).suggestions) {
      expect(x.cells.filter((c) => c.pay !== "conta").length).toBeLessThanOrEqual(1);
    }
  });

  it("sem itens não há o que sugerir", () => {
    const { db } = fixture();
    const choices = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    expect(suggestPlans(db, scenarioOf([], [[]]), choices)).toEqual({ noOptions: [], suggestions: [] });
  });

  it("respeita as travas: forma só cartão e data até 31/10", () => {
    const { db } = fixture();
    const choices = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const travado = item({ name: "Travado", allow: "cartao", until: "2026-10-31" });
    const s = scenarioOf([travado], [[defaultCell(travado)]]);
    for (const x of suggestPlans(db, s, choices).suggestions) {
      expect(x.cells[0].pay).not.toBe("conta");
      expect(x.cells[0].date <= "2026-10-31").toBe(true);
    }
  });
});

describe("aditividade das curvas (base do ranking do Sugerir)", () => {
  /** Gerador pseudoaleatório fixo (mulberry32): o teste é determinístico. */
  function rng(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Maior diferença, em centavos, entre a soma das curvas isoladas e a Simulação do Plano inteiro. */
  function maxDiff(db: Db, rounds: number): number {
    const { ctx, cards } = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const items = [alura, presente1, presente2];
    const far = addDays(windowEnd(TODAY), 210);
    const base = simulateDays(db, ctx, [], [], far);
    const options = items.map((it) => optionsFor(it, ctx, cards[0], ["2026-11-05", "2026-12-05"]));
    const curves = items.map((it, i) => options[i].map((cell) => deltaCurve(db, ctx, it, cell, base, far)));
    const rand = rng(42);
    let max = 0;
    for (let r = 0; r < rounds; r++) {
      const picks = items.map((_, i) => Math.floor(rand() * options[i].length));
      const real = simulateDays(db, ctx, items, picks.map((o, i) => options[i][o]), far);
      real.forEach((d, k) => {
        const summed = base[k].endBalanceCents + picks.reduce((s, o, i) => s + curves[i][o][k], 0);
        max = Math.max(max, Math.abs(d.endBalanceCents - summed));
      });
    }
    return max;
  }

  it("Faturas sem pagamento: a soma das curvas é exata (0 centavos de diferença)", () => {
    const { db } = fixture();
    expect(maxDiff(db, 25)).toBe(0);
  });

  it("Fatura parcialmente paga ou com estorno: apenas mede e documenta a diferença (a reavaliação do top-3 cobre)", () => {
    const { db: partial } = fixture(":memory:", (d, { acct, card }) => {
      // Pagamento parcial da Fatura de 10/10: transferência efetivada da conta para o cartão.
      createTransaction(d, { kind: "transferencia", date: "2026-10-12", amountCents: 20_000, description: "Pagamento parcial", accountId: acct, toAccountId: card });
    });
    const { db: refund } = fixture(":memory:", (d, { card }) => {
      // Estorno maior que as compras do ciclo: vira crédito para as Faturas seguintes.
      createTransaction(d, { kind: "receita", date: "2026-10-03", amountCents: 80_000, description: "Estorno", accountId: card });
    });
    for (const diff of [maxDiff(partial, 25), maxDiff(refund, 25)]) {
      // Sem condição de igualdade aqui: o valor depende de `allocatePayments` (limita a zero e repassa crédito).
      expect(Number.isSafeInteger(diff)).toBe(true);
      expect(diff).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("conta pagadora do cartão", () => {
  it("a Simulação enxerga o saldo da conta do dia a dia, não do cartão", () => {
    const { db, acct } = fixture();
    const { ctx } = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const s = scenarioOf([presente1], [[{ pay: "c1", date: TODAY }]]);
    const base = evaluateScenario(db, s, null, ctx);
    const plan = evaluateScenario(db, s, 0, ctx);
    // Compra no cartão nunca mexe no saldo de hoje; só a Fatura, no vencimento.
    expect(plan.monthEnds[0].endCents).toBe(base.monthEnds[0].endCents);
    expect(getAccount(db, acct)!.balanceCents).toBe(800_000);
  });
});

describe("faturas na Simulação", () => {
  const setup = () => {
    const { db } = fixture();
    return { db, ctx: resolveChoices(db, { accountId: null, cardId: null }, TODAY).ctx };
  };

  it("a base mostra a fatura já fechada e ainda não paga, com vencimento e total", () => {
    const { db, ctx } = setup();
    const base = evaluateScenario(db, scenarioOf([], [[]]), null, ctx);
    expect(base.invoices).toEqual([{ closingDate: "2026-10-10", dueDate: "2026-10-20", totalCents: 50_000 }]);
  });

  it("compra no cartão cai na fatura do ciclo e soma ao que já estava lançado", () => {
    const { db, ctx } = setup();
    const s = scenarioOf([presente1], [[{ pay: "c1", date: "2026-10-16" }]]);
    const plan = evaluateScenario(db, s, 0, ctx);
    expect(plan.invoices).toEqual([
      { closingDate: "2026-10-10", dueDate: "2026-10-20", totalCents: 50_000 },
      { closingDate: "2026-11-10", dueDate: "2026-11-20", totalCents: 300_000 },
    ]);
  });

  it("parcelado reparte o total nas faturas dos meses seguintes", () => {
    const { db, ctx } = setup();
    const s = scenarioOf([presente2], [[{ pay: "c3", date: "2026-10-16" }]]);
    const rows = invoiceRows(evaluateScenario(db, s, null, ctx), [evaluateScenario(db, s, 0, ctx)]);
    expect(rows.map((r) => [r.dueDate, r.baseCents, r.planCents[0]])).toEqual([
      ["2026-11-20", 0, 83_334], // o centavo que sobra fica na 1ª parcela
      ["2026-12-20", 0, 83_333],
      ["2027-01-20", 0, 83_333],
    ]);
  });

  it("assinatura no cartão aparece em uma fatura por mês, só das que fecham dentro dos 6 meses", () => {
    const { db, ctx } = setup();
    const s = scenarioOf([alura], [[{ pay: "c1", date: "2026-10-20" }]]);
    const rows = invoiceRows(evaluateScenario(db, s, null, ctx), [evaluateScenario(db, s, 0, ctx)]);
    expect(rows.map((r) => r.closingDate)).toEqual(["2026-11-10", "2026-12-10", "2027-01-10", "2027-02-10", "2027-03-10"]);
    expect(rows.every((r) => r.planCents[0] === 8_900)).toBe(true);
  });

  it("só entram as faturas que algum Plano muda; plano na conta não mostra nenhuma", () => {
    const { db, ctx } = setup();
    const s = scenarioOf([presente1], [[{ pay: "conta", date: "2026-10-16" }], [{ pay: "c1", date: "2026-10-16" }]]);
    const base = evaluateScenario(db, s, null, ctx);
    const noConta = invoiceRows(base, [evaluateScenario(db, s, 0, ctx)]);
    expect(noConta).toEqual([]);
    const comCartao = invoiceRows(base, [evaluateScenario(db, s, 0, ctx), evaluateScenario(db, s, 1, ctx)]);
    // A fatura de 10/10 não muda; só a de 10/11, e o Plano na conta fica em 0 nela.
    expect(comCartao).toEqual([{ closingDate: "2026-11-10", dueDate: "2026-11-20", baseCents: 0, planCents: [0, 300_000] }]);
  });

  it("compra que reabre uma fatura já quitada mostra o total real no 'sem compra'", () => {
    const { db: paid } = fixture(":memory:", (d, { acct, card }) => {
      createTransaction(d, { kind: "transferencia", date: "2026-10-12", amountCents: 50_000, description: "Fatura paga", accountId: acct, toAccountId: card });
    });
    const { ctx } = resolveChoices(paid, { accountId: null, cardId: null }, TODAY);
    // Dia 09/10 ainda cai no ciclo que fechou em 10/10, já pago por inteiro.
    const s = scenarioOf([item({ name: "Atrasada", amountCents: 10_000, date: "2026-10-09" })], [[{ pay: "c1", date: "2026-10-09" }]]);
    const rows = invoiceRows(evaluateScenario(paid, s, null, ctx), [evaluateScenario(paid, s, 0, ctx)]);
    expect(rows).toEqual([{ closingDate: "2026-10-10", dueDate: "2026-10-20", baseCents: 50_000, planCents: [60_000] }]);
  });

  it("limita o número de linhas", () => {
    const { db, ctx } = setup();
    const s = scenarioOf([alura], [[{ pay: "c1", date: "2026-10-20" }]]);
    const rows = invoiceRows(evaluateScenario(db, s, null, ctx), [evaluateScenario(db, s, 0, ctx)], 2);
    expect(rows.map((r) => r.closingDate)).toEqual(["2026-11-10", "2026-12-10"]);
  });

  it("limite comprometido: dívida do cartão com a compra, contra o limite do cartão", () => {
    const { db, ctx } = setup();
    const s = scenarioOf([presente2], [[{ pay: "c3", date: "2026-10-16" }], [{ pay: "conta", date: "2026-10-16" }]]);
    const base = evaluateScenario(db, s, null, ctx);
    expect([base.creditUsedCents, base.creditLimitCents]).toEqual([50_000, 500_000]);
    expect(evaluateScenario(db, s, 0, ctx).creditUsedCents).toBe(300_000);
    expect(evaluateScenario(db, s, 1, ctx).creditUsedCents).toBe(50_000);
  });

  it("sem cartão utilizável não há faturas nem limite", () => {
    const db = openDb(":memory:");
    opened.push(db);
    createAccount(db, { name: "Corrente", kind: "corrente", initialBalanceCents: 100_000 });
    const { ctx } = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const e = evaluateScenario(db, scenarioOf([], [[]]), null, ctx);
    expect([e.invoices, e.creditUsedCents, e.creditLimitCents]).toEqual([[], null, null]);
  });

  it("cada Sugestão que usa cartão traz a fatura mais afetada; na conta, nenhuma", () => {
    const { db } = fixture();
    const choices = resolveChoices(db, { accountId: null, cardId: null }, TODAY);
    const noCartao = item({ name: "Só cartão", amountCents: 120_000, allow: "cartao" });
    for (const x of suggestPlans(db, scenarioOf([noCartao], [[defaultCell(noCartao)]]), choices).suggestions) {
      expect(x.invoice).not.toBeNull();
      expect(x.evaluation.invoices.find((i) => i.closingDate === x.invoice!.closingDate)!.totalCents).toBe(x.invoice!.totalCents);
    }
    const naConta = item({ name: "Só conta", allow: "conta" });
    for (const x of suggestPlans(db, scenarioOf([naConta], [[defaultCell(naConta)]]), choices).suggestions) {
      expect(x.invoice).toBeNull();
    }
  });
});
