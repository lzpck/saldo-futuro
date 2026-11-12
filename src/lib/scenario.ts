// Cenário do simulador de compras: tipos, validação e codec da URL. Módulo puro (sem banco, sem UI).
// O Cenário inteiro mora na query string (?c=JSON) e é entrada não confiável: tudo passa pelo Zod.

import { z } from "zod";
import { isISODate } from "./dates";
import { addDays } from "./projection";

export const MAX_ITEMS = 6;
export const MAX_PLANS = 4;
export const MAX_AMOUNT_CENTS = 10_000_000_000;
export const MAX_NAME_LENGTH = 80;
/** Datas aceitas: de hoje menos 31 dias até hoje mais 800 dias. */
export const DATE_PAST_DAYS = 31;
export const DATE_FUTURE_DAYS = 800;

/** Forma de pagar: na conta (à vista) ou no cartão em 1x, 2x, 3x ou 6x (sem juros). */
export const PAY_FORMS = ["conta", "c1", "c2", "c3", "c6"] as const;
export type PayForm = (typeof PAY_FORMS)[number];

export const PAY_LABEL: Record<PayForm, string> = {
  conta: "Conta",
  c1: "Cartão 1x",
  c2: "Cartão 2x",
  c3: "Cartão 3x",
  c6: "Cartão 6x",
};

/** Nome da forma de pagar: assinatura no cartão é só "Cartão" (não existe "1x" para quem assina). */
export const payLabel = (p: PayForm, type: ItemType): string => (type === "mensal" && p === "c1" ? "Cartão" : PAY_LABEL[p]);

export const isCardForm = (p: PayForm) => p !== "conta";
/** Número de parcelas no cartão (1 = à vista no cartão); 0 na conta. */
export const installmentsOf = (p: PayForm) => (p === "conta" ? 0 : Number(p.slice(1)));

/** Trava do "Sugerir" por item: forma de pagar permitida. */
export const ALLOWED = ["qualquer", "conta", "cartao"] as const;
export type Allowed = (typeof ALLOWED)[number];

export const ITEM_TYPES = ["unica", "mensal"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export type ScenarioItem = {
  name: string;
  type: ItemType;
  amountCents: number;
  /** Data da compra (única) ou do primeiro pagamento (mensal); é a data inicial de cada Plano. */
  date: string;
  categoryId: number | null;
  /** Trava do "Sugerir": forma permitida. */
  allow: Allowed;
  /** Trava do "Sugerir": só opções até esta data (inclusive). */
  until: string | null;
};

/** Como um item é pago num Plano. */
export type Cell = { pay: PayForm; date: string };
/** Um jeito de pagar e datar todos os itens: uma célula por item, na ordem dos itens. */
export type Plan = { cells: Cell[] };

export type Scenario = {
  /** Conta que paga à vista; null = a primeira favorita. */
  accountId: number | null;
  /** Cartão do Cenário; null = o primeiro favorito. */
  cardId: number | null;
  items: ScenarioItem[];
  plans: Plan[];
};

/** Só recorrência mensal no cartão à vista; parcelar vale só para compra única. */
export const formsFor = (type: ItemType): readonly PayForm[] => (type === "mensal" ? ["conta", "c1"] : PAY_FORMS);

export const defaultCell = (item: Pick<ScenarioItem, "date">): Cell => ({ pay: "conta", date: item.date });

/** A tela abre com dois Planos (A e B), o B copiando o A. */
export const emptyScenario = (): Scenario => ({ accountId: null, cardId: null, items: [], plans: [{ cells: [] }, { cells: [] }] });

export const planLabel = (index: number) => `Plano ${String.fromCharCode(65 + index)}`;

export function scenarioSchema(today: string) {
  const min = addDays(today, -DATE_PAST_DAYS);
  const max = addDays(today, DATE_FUTURE_DAYS);
  const date = z
    .string()
    .refine(isISODate, "Data inválida.")
    .refine((d) => d >= min && d <= max, "Data fora da janela permitida.");
  const id = z.number().int().positive().nullable();
  const item = z.strictObject({
    name: z.string().trim().min(1, "Informe o nome.").max(MAX_NAME_LENGTH),
    type: z.enum(ITEM_TYPES),
    amountCents: z.number().int().min(1).max(MAX_AMOUNT_CENTS),
    date,
    categoryId: id,
    allow: z.enum(ALLOWED),
    until: date.nullable(),
  });
  const cell = z.strictObject({ pay: z.enum(PAY_FORMS), date });
  return z
    .strictObject({
      accountId: id,
      cardId: id,
      items: z.array(item).max(MAX_ITEMS),
      plans: z.array(z.strictObject({ cells: z.array(cell) })).max(MAX_PLANS),
    })
    .superRefine((s, ctx) => {
      s.plans.forEach((plan, p) => {
        if (plan.cells.length !== s.items.length) {
          ctx.addIssue({ code: "custom", message: "Cada Plano precisa de uma célula por item.", path: ["plans", p, "cells"] });
          return;
        }
        plan.cells.forEach((c, i) => {
          if (!formsFor(s.items[i].type).includes(c.pay)) {
            ctx.addIssue({ code: "custom", message: "Forma de pagar inválida para este item.", path: ["plans", p, "cells", i, "pay"] });
          }
        });
      });
    });
}

export type DecodeResult = { ok: true; scenario: Scenario } | { ok: false };

/** Valor de `?c=` → Cenário. Ausente = Cenário vazio; inválido = `{ ok: false }` (a tela mostra o aviso). */
export function decodeScenario(raw: string | undefined, today: string): DecodeResult {
  if (raw === undefined || raw === "") return { ok: true, scenario: emptyScenario() };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  const parsed = scenarioSchema(today).safeParse(json);
  if (!parsed.success) return { ok: false };
  const scenario = parsed.data;
  // Sem Planos, volta ao padrão de dois Planos com as células iniciais dos itens.
  if (scenario.plans.length === 0) scenario.plans = [0, 1].map(() => ({ cells: scenario.items.map(defaultCell) }));
  return { ok: true, scenario };
}

export const encodeScenario = (s: Scenario): string => JSON.stringify(s);

/** Link para uma tela do simulador com o Cenário na URL (mais os parâmetros extras). */
export function scenarioHref(s: Scenario, path = "/simular", extra: Record<string, string> = {}): string {
  return `${path}?${new URLSearchParams({ c: encodeScenario(s), ...extra })}`;
}

/** Algum item ou célula com data anterior a hoje: o resultado passa a considerar hoje. */
export function hasPastDates(s: Scenario, today: string): boolean {
  return s.items.some((i) => i.date < today) || s.plans.some((p) => p.cells.some((c) => c.date < today));
}
