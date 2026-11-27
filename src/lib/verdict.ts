// Veredito do Resumo: a leitura de uma frase sobre o menor saldo projetado. Módulo puro (sem banco, sem UI).

export type Verdict = "deficit" | "tight" | "ok";

/** Menor saldo abaixo desta fração do saldo de hoje conta como "sem folga". */
export const TIGHT_MARGIN = 0.1;

export function verdict(lowestCents: number, todayCents: number): Verdict {
  if (lowestCents < 0) return "deficit";
  return lowestCents === 0 || lowestCents < Math.max(todayCents, 0) * TIGHT_MARGIN ? "tight" : "ok";
}
