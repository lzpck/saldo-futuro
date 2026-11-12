import { describe, expect, it } from "vitest";
import { payLabel, decodeScenario, defaultCell, emptyScenario, encodeScenario, hasPastDates, type Scenario, type ScenarioItem } from "./scenario";

const TODAY = "2026-10-15";

const item = (over: Partial<ScenarioItem> = {}): ScenarioItem => ({
  name: "Presente 1",
  type: "unica",
  amountCents: 30_000,
  date: "2026-10-20",
  categoryId: null,
  allow: "qualquer",
  until: null,
  ...over,
});

const scenario = (items: ScenarioItem[] = [item()], over: Partial<Scenario> = {}): Scenario => ({
  accountId: null,
  cardId: null,
  items,
  plans: [{ cells: items.map(defaultCell) }, { cells: items.map((i) => ({ pay: "c3" as const, date: i.date })) }],
  ...over,
});

describe("codec do cenário na URL", () => {
  it("ida e volta mantém o cenário", () => {
    const s = scenario([item(), item({ name: "Alura", type: "mensal", amountCents: 8_900, categoryId: 4, allow: "cartao", until: "2026-11-30" })]);
    s.plans[1].cells[1] = { pay: "c1", date: "2026-11-20" };
    const result = decodeScenario(encodeScenario(s), TODAY);
    expect(result).toEqual({ ok: true, scenario: s });
  });

  it("sem parâmetro é o cenário vazio, com dois planos", () => {
    expect(decodeScenario(undefined, TODAY)).toEqual({ ok: true, scenario: emptyScenario() });
    expect(decodeScenario("", TODAY)).toEqual({ ok: true, scenario: emptyScenario() });
  });

  it("sem planos volta ao padrão de dois planos com as células iniciais", () => {
    const s = scenario([item()], { plans: [] });
    const result = decodeScenario(encodeScenario(s), TODAY);
    expect(result.ok && result.scenario.plans).toEqual([{ cells: [defaultCell(item())] }, { cells: [defaultCell(item())] }]);
  });
});

describe("validação do cenário (entrada não confiável)", () => {
  const rejects = (s: unknown) => expect(decodeScenario(JSON.stringify(s), TODAY)).toEqual({ ok: false });

  it("rejeita JSON quebrado e tipos errados", () => {
    expect(decodeScenario("{nao e json", TODAY)).toEqual({ ok: false });
    rejects([]);
    rejects("texto");
  });

  it("rejeita valor negativo, zero, fracionado e acima do teto", () => {
    for (const amountCents of [-1, 0, 10.5, 10_000_000_001, Number.MAX_SAFE_INTEGER + 2]) {
      rejects(scenario([item({ amountCents })]));
    }
  });

  it("aceita o teto exato do valor", () => {
    expect(decodeScenario(encodeScenario(scenario([item({ amountCents: 10_000_000_000 })])), TODAY).ok).toBe(true);
  });

  it("rejeita data inválida e fora da janela (hoje -31 a hoje +800)", () => {
    rejects(scenario([item({ date: "2026-02-30" })]));
    rejects(scenario([item({ date: "20/10/2026" })]));
    rejects(scenario([item({ date: "2026-09-13" })]));
    rejects(scenario([item({ date: "2028-12-24" })]));
  });

  it("aceita as bordas da janela de datas", () => {
    expect(decodeScenario(encodeScenario(scenario([item({ date: "2026-09-14" })])), TODAY).ok).toBe(true);
    expect(decodeScenario(encodeScenario(scenario([item({ date: "2028-12-23" })])), TODAY).ok).toBe(true);
  });

  it("rejeita 7 itens e 5 planos", () => {
    rejects(scenario(Array.from({ length: 7 }, () => item())));
    const s = scenario();
    s.plans = Array.from({ length: 5 }, () => ({ cells: [defaultCell(item())] }));
    rejects(s);
  });

  it("aceita 6 itens e 4 planos", () => {
    const items = Array.from({ length: 6 }, () => item());
    const s = scenario(items);
    s.plans = Array.from({ length: 4 }, () => ({ cells: items.map(defaultCell) }));
    expect(decodeScenario(encodeScenario(s), TODAY).ok).toBe(true);
  });

  it("rejeita nome vazio ou com mais de 80 caracteres", () => {
    rejects(scenario([item({ name: "   " })]));
    rejects(scenario([item({ name: "x".repeat(81) })]));
  });

  it("rejeita forma de pagar fora da lista e parcelar item mensal", () => {
    const s = scenario();
    (s.plans[0].cells[0] as { pay: string }).pay = "c12";
    rejects(s);
    const mensal = scenario([item({ type: "mensal" })]);
    mensal.plans[0].cells[0].pay = "c3";
    rejects(mensal);
  });

  it("rejeita plano com número de células diferente do de itens", () => {
    rejects(scenario([item()], { plans: [{ cells: [] }] }));
  });

  it("rejeita campos desconhecidos", () => {
    rejects({ ...scenario(), extra: 1 });
  });
});

describe("datas no passado", () => {
  it("detecta item ou célula com data anterior a hoje", () => {
    expect(hasPastDates(scenario(), TODAY)).toBe(false);
    expect(hasPastDates(scenario([item({ date: "2026-10-10" })]), TODAY)).toBe(true);
    const s = scenario();
    s.plans[1].cells[0].date = "2026-10-01";
    expect(hasPastDates(s, TODAY)).toBe(true);
  });
});

describe("rótulo da forma de pagar", () => {
  it("assinatura no cartão é só \"Cartão\"; compra única mantém 1x, 2x, 3x e 6x", () => {
    expect(payLabel("c1", "mensal")).toBe("Cartão");
    expect(payLabel("c1", "unica")).toBe("Cartão 1x");
    expect(payLabel("c3", "unica")).toBe("Cartão 3x");
    expect(payLabel("conta", "mensal")).toBe("Conta");
  });
});
