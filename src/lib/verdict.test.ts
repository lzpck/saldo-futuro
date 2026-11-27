import { describe, expect, it } from "vitest";
import { verdict } from "./verdict";

describe("verdict (menor saldo projetado contra o saldo de hoje)", () => {
  it("negativo é déficit", () => {
    expect(verdict(-1, 100_000)).toBe("deficit");
  });

  it("positivo, mas perto de zero, é sem folga: R$ 3,00 não é saudável", () => {
    expect(verdict(300, 100_000)).toBe("tight");
    expect(verdict(0, 100_000)).toBe("tight");
    expect(verdict(0, 0)).toBe("tight");
  });

  it("com pelo menos 10% do saldo de hoje de sobra, está no azul", () => {
    expect(verdict(10_000, 100_000)).toBe("ok");
    expect(verdict(50_000, 100_000)).toBe("ok");
  });

  it("saldo de hoje negativo não deixa nenhum positivo virar sem folga", () => {
    expect(verdict(500, -2_000)).toBe("ok");
  });
});
