import type { AccountKind } from "./repos/accounts";

/** Cor da cédula de cada tipo de conta, como fundo (filete da linha, ponto do chip). Escritas por extenso para o Tailwind enxergá-las. */
export const CEDULA_BG: Record<AccountKind, string> = {
  corrente: "bg-cedula-corrente",
  carteira: "bg-cedula-carteira",
  cartao: "bg-cedula-cartao",
  beneficio: "bg-cedula-beneficio",
  caixinha: "bg-cedula-caixinha",
};
