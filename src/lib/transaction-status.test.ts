import { describe, expect, it } from "vitest";
import { deriveStatus } from "./transaction-status";

const base = { today: "2026-06-10", onCard: false, recurring: false };

describe("deriveStatus", () => {
  it("cartão: compra é sempre efetivada, mesmo com data futura", () => {
    expect(deriveStatus({ ...base, onCard: true, date: "2026-06-20" })).toBe("efetivado");
  });

  it("cartão: ocorrência futura de recorrência fica prevista", () => {
    expect(deriveStatus({ ...base, onCard: true, recurring: true, date: "2026-06-20" })).toBe("previsto");
    expect(deriveStatus({ ...base, onCard: true, recurring: true, date: "2026-06-10" })).toBe("efetivado");
  });

  it("débito: futuro é previsto, hoje e passado são efetivados", () => {
    expect(deriveStatus({ ...base, date: "2026-06-11" })).toBe("previsto");
    expect(deriveStatus({ ...base, date: "2026-06-10" })).toBe("efetivado");
    expect(deriveStatus({ ...base, date: "2026-06-01" })).toBe("efetivado");
  });

  it("débito em atraso: editar sem mexer na data mantém previsto", () => {
    const existing = { date: "2026-06-01", status: "previsto" as const };
    expect(deriveStatus({ ...base, date: "2026-06-01", existing })).toBe("previsto");
  });

  it("débito: mudar a data volta a derivar da data", () => {
    const existing = { date: "2026-06-01", status: "previsto" as const };
    expect(deriveStatus({ ...base, date: "2026-06-05", existing })).toBe("efetivado");
  });
});
