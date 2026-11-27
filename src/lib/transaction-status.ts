import type { TransactionStatus } from "./repos/transactions";

/**
 * Situação de uma despesa/receita, sem perguntar à pessoa.
 * - Cartão: a compra já aconteceu (Efetivada); só a ocorrência futura de uma recorrência fica Prevista.
 * - Débito: data futura = Previsto, senão já aconteceu. Ao editar sem mexer na data, mantém a situação
 *   salva, para uma conta em atraso não virar "paga" só porque alguém trocou a descrição.
 */
export function deriveStatus(p: {
  date: string;
  today: string;
  onCard: boolean;
  recurring: boolean;
  existing?: { date: string; status: TransactionStatus };
}): TransactionStatus {
  if (p.onCard) return p.recurring && p.date > p.today ? "previsto" : "efetivado";
  if (p.existing && p.existing.date === p.date) return p.existing.status;
  return p.date > p.today ? "previsto" : "efetivado";
}
