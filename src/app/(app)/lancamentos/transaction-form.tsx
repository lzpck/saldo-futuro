"use client";

import { useSearchParams } from "next/navigation";
import { useActionState, useState } from "react";
import { saveTransaction } from "@/app/actions/transactions";
import { SeedFields } from "@/components/seed-fields";
import { shiftMonth } from "@/lib/prediction";
import { formatMoneyField, parseBRL } from "@/lib/money";
import { benefitWarnings } from "@/lib/benefit";
import { formatDateBR } from "@/lib/dates";
import { addMonthsClamped, FREQUENCIES, FREQUENCY_LABEL, type Frequency } from "@/lib/recurrence";
import { isBenefit, isCard, type AccountWithBalance } from "@/lib/repos/accounts";
import type { Category } from "@/lib/repos/categories";
import type { Transaction, TransactionKind, TransactionStatus } from "@/lib/repos/transactions";
import { AccountOptions } from "@/components/account-options";
import { defaultAccountId } from "@/lib/account-options";
import { deriveStatus } from "@/lib/transaction-status";
import { RETURN_PARAM } from "@/lib/return-to";
import { MoneyInput } from "@/components/money-input";
import { ModalField, useCloseOnDone } from "@/components/modal";

const KINDS: { value: TransactionKind; label: string }[] = [
  { value: "despesa", label: "Despesa" },
  { value: "receita", label: "Receita" },
  { value: "transferencia", label: "Transferência" },
];

const STATUSES: { value: TransactionStatus }[] = [{ value: "efetivado" }, { value: "previsto" }];

// Seletor neutro: só um ponto colorido distingue o tipo, para o botão de salvar continuar sendo o destaque.
const SEGMENT_ON = "bg-surface-container-highest font-medium text-on-surface ring-1 ring-outline-variant";
const KIND_DOT: Record<TransactionKind, string> = {
  despesa: "bg-tertiary-container",
  receita: "bg-primary",
  transferencia: "bg-secondary",
};

type Repeat = "none" | "recorrente" | "parcelado";

export function TransactionForm({
  accounts,
  categories,
  defaultDate,
  existing,
  occurrence,
  initialRepeat = "none",
  initialAccountId,
}: {
  accounts: AccountWithBalance[];
  categories: Category[];
  /** Hoje (AAAA-MM-DD). */
  defaultDate: string;
  existing?: Transaction;
  /** Edição de uma ocorrência de recorrência: o tipo fica fixo e nada se repete. */
  occurrence?: { recurrenceId: number; date: string };
  initialRepeat?: Repeat;
  /** Conta pré-selecionada ao criar (ex.: vindo da página de um cartão). */
  initialAccountId?: number;
}) {
  const [state, action, pending] = useActionState(saveTransaction, undefined);
  const closing = useCloseOnDone(state);
  const returnTo = useSearchParams().get(RETURN_PARAM);
  const [kind, setKind] = useState<TransactionKind>(existing?.kind ?? "despesa");
  const [date, setDate] = useState(existing?.date ?? defaultDate);
  const [dateStatus, setStatus] = useState<TransactionStatus>(existing?.status ?? "efetivado");
  const [statusTouched, setStatusTouched] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>(initialRepeat);
  const [isVariable, setIsVariable] = useState(false);
  const [amountMode, setAmountMode] = useState<"parcela" | "total">("parcela");
  const [firstNo, setFirstNo] = useState(1);
  const [accountId, setAccountId] = useState<number>(
    existing?.accountId ?? initialAccountId ?? defaultAccountId(accounts) ?? 0,
  );
  const [creditPicked, setCreditPicked] = useState(() => accounts.some((a) => a.id === accountId && isCard(a)));
  // Transferência só move dinheiro entre contas: cartão fica de fora. Receita não escolhe Débito/Crédito:
  // cai numa conta e, se for um estorno, o cartão está na mesma lista.
  const credit = creditPicked && kind === "despesa";
  const modeAccounts = kind === "receita" ? accounts : accounts.filter((a) => isCard(a) === credit);
  const hasCards = accounts.some((a) => isCard(a) && !a.archived);
  const showMode = kind === "despesa";
  function pickMode(toCredit: boolean) {
    setCreditPicked(toCredit);
    setAccountId(defaultAccountId(accounts.filter((a) => isCard(a) === toCredit)) ?? 0);
  }
  const [amountText, setAmountText] = useState(existing ? formatMoneyField(existing.amountCents) : "");
  const [categoryId, setCategoryId] = useState<number | null>(existing?.categoryId ?? null);
  const benefitAccount = accounts.find((a) => a.id === accountId && isBenefit(a));
  const warnings = benefitAccount
    ? benefitWarnings({
        account: benefitAccount,
        kind,
        amountCents: amountText.trim() === "" ? null : parseBRL(amountText),
        categoryId: kind === "despesa" ? categoryId : null,
        categories,
        checkBalance: !existing,
      })
    : [];
  const onCard = accounts.find((a) => a.id === accountId && isCard(a));
  const canRepeat = !existing && !occurrence && kind !== "transferencia";
  const activeRepeat: Repeat = canRepeat && (repeat !== "parcelado" || kind === "despesa") ? repeat : "none";

  // No cartão a compra já aconteceu: é sempre Efetivada, sem escolha. Só a ocorrência de uma
  // recorrência ainda não é compra: fica Prevista até a data chegar.
  // Débito também não pergunta: data futura = Previsto, senão já aconteceu. Só a transferência escolhe.
  const cardLocked = kind !== "transferencia";
  const recurring = activeRepeat === "recorrente" || !!occurrence || existing?.recurrenceId != null;
  const status: TransactionStatus = cardLocked
    ? deriveStatus({ date, today: defaultDate, onCard: !!onCard, recurring, existing })
    : dateStatus;
  const cats = categories.filter((c) => c.kind === kind);
  const parents = cats.filter((c) => c.parentId === null);

  // defaultDate é "hoje". Data futura sugere Previsto, enquanto a pessoa não escolher.
  function changeDate(value: string) {
    setDate(value);
    if (!statusTouched && value) setStatus(value > defaultDate ? "previsto" : "efetivado");
  }

  const variable = activeRepeat === "recorrente" && isVariable;
  const amountLabel =
    activeRepeat === "parcelado"
      ? amountMode === "total" && firstNo === 1 ? "Valor total da compra" : "Valor de cada parcela"
      : variable ? "Valor estimado (usado até haver histórico)" : "Valor";
  const dateLabel = activeRepeat === "parcelado" ? "Vencimento da 1ª parcela" : activeRepeat === "recorrente" ? "Primeira data" : "Data";

  return (
    <form action={action} className="card space-y-4">
      <ModalField />
      {returnTo && <input type="hidden" name="voltar" value={returnTo} />}
      {existing && <input type="hidden" name="id" value={existing.id} />}
      {occurrence && (
        <>
          <input type="hidden" name="recurrenceId" value={occurrence.recurrenceId} />
          <input type="hidden" name="occurrenceDate" value={occurrence.date} />
        </>
      )}

      {occurrence ? (
        <>
          <input type="hidden" name="kind" value={kind} />
          <p className="rounded-xl bg-surface-container-low px-3.5 py-2.5 text-xs text-on-surface-variant">
            Você está editando só esta ocorrência da recorrência. As outras não mudam.
          </p>
        </>
      ) : (
        <div role="radiogroup" aria-label="Tipo" className="grid grid-cols-3 gap-1 rounded-xl bg-surface-container-low p-1">
          {KINDS.map((k) => (
            <label
              key={k.value}
              className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-center text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
                kind === k.value ? SEGMENT_ON : "text-on-surface-variant"
              }`}
            >
              <input
                type="radio"
                name="kind"
                value={k.value}
                checked={kind === k.value}
                onChange={() => {
                  setKind(k.value);
                  setCategoryId(null);
                  if (k.value !== "despesa" && accounts.some((a) => a.id === accountId && isCard(a))) pickMode(false);
                }}
                className="sr-only"
              />
              <span aria-hidden className={`h-2 w-2 rounded-full ${KIND_DOT[k.value]}`} />
              {k.label}
            </label>
          ))}
        </div>
      )}

      <div>
        <label htmlFor="amount" className="label">{amountLabel}</label>
        <MoneyInput
          id="amount"
          name="amount"
          placeholder="0,00"
          value={amountText}
          onValueChange={setAmountText}
          autoFocus
          required
          className={`input py-3 text-3xl font-semibold ${kind === "despesa" ? "text-tertiary" : kind === "receita" ? "text-primary" : ""}`}
        />
      </div>

      <div>
        <label htmlFor="description" className="label">Descrição</label>
        <input id="description" name="description" defaultValue={existing?.description} required maxLength={120} className="input" />
      </div>

      {kind !== "transferencia" && (
        <div>
          <label htmlFor="categoryId" className="label">Categoria</label>
          <select id="categoryId" name="categoryId" value={categoryId ?? ""} onChange={(e) => setCategoryId(e.target.value === "" ? null : Number(e.target.value))} className="input" key={kind}>
            <option value="">Sem categoria</option>
            {parents.map((p) => (
              <optgroup key={p.id} label={`${p.icon} ${p.name}`}>
                <option value={p.id}>{p.name}</option>
                {cats.filter((c) => c.parentId === p.id).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      )}

      <div>
        <label htmlFor="accountId" className="label">{kind === "transferencia" ? "Origem" : kind === "receita" ? "Recebido em" : "Pago com"}</label>
        {showMode && (
          <div role="radiogroup" aria-label="Forma de pagamento" className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-surface-container-low p-1">
            {([false, true] as const).map((toCredit) => (
              <button
                key={String(toCredit)}
                type="button"
                role="radio"
                aria-checked={credit === toCredit}
                disabled={toCredit && !hasCards && !credit}
                onClick={() => pickMode(toCredit)}
                className={`min-h-11 rounded-lg py-2 text-center text-sm transition disabled:opacity-40 ${
                  credit === toCredit ? SEGMENT_ON : "text-on-surface-variant"
                }`}
              >
                {toCredit ? "Crédito" : "Débito"}
              </button>
            ))}
          </div>
        )}
        <select id="accountId" name="accountId" value={accountId} onChange={(e) => setAccountId(Number(e.target.value))} required className="input">
          <AccountOptions accounts={modeAccounts} />
        </select>
        {/* Linha sempre presente: trocar Débito/Crédito não faz o formulário pular. */}
        <p className="mt-1.5 min-h-4 text-xs text-on-surface-variant">
          {onCard && kind !== "transferencia" && (kind === "receita"
            ? "Estorno no cartão: abate a fatura em que cair."
            : "Compra no cartão: entra na fatura do ciclo e só sai da sua conta no vencimento dela.")}
          {!hasCards && !credit && kind === "despesa" && "Para lançar no crédito, cadastre um cartão em Contas."}
        </p>
      </div>

      {kind === "transferencia" && (
        <div>
          <label htmlFor="toAccountId" className="label">Destino</label>
          <select id="toAccountId" name="toAccountId" defaultValue={existing?.toAccountId ?? ""} required className="input">
            <option value="" disabled>Escolha…</option>
            {/* Inclui cartões: transferir para um cartão é como se paga a fatura. */}
            <AccountOptions accounts={accounts} />
          </select>
        </div>
      )}

      <div>
        <label htmlFor="date" className="label">{dateLabel}</label>
        <input id="date" name="date" type="date" value={date} onChange={(e) => changeDate(e.target.value)} required className="input" />
      </div>

      {cardLocked ? (
        <input type="hidden" name="status" value={status} />
      ) : (
      <fieldset>
        <legend className="label">{activeRepeat === "none" ? "Situação" : activeRepeat === "parcelado" ? "Situação da 1ª parcela" : "Situação da 1ª ocorrência"}</legend>
        <div role="radiogroup" className="grid grid-cols-2 gap-1 rounded-xl bg-surface-container-low p-1">
          {STATUSES.map((s) => (
            <label
              key={s.value}
              className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg py-2 text-center text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${
                status === s.value ? SEGMENT_ON : "text-on-surface-variant"
              }`}
            >
              <input
                type="radio"
                name="status"
                value={s.value}
                checked={status === s.value}
                onChange={() => {
                  setStatus(s.value);
                  setStatusTouched(true);
                }}
                className="sr-only"
              />
              {s.value === "efetivado" ? "Já feita" : "Vou fazer"}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-on-surface-variant">
          {status === "previsto"
            ? "Entra na projeção de saldo, mas ainda não muda o saldo atual."
            : "Já aconteceu: muda o saldo atual."}
        </p>
      </fieldset>
      )}

      {canRepeat && (
        <div className="space-y-3 rounded-xl border border-outline-variant/60 p-3.5">
          <div>
            <label htmlFor="repeat" className="label">Repetição</label>
            <select id="repeat" name="repeat" value={activeRepeat} onChange={(e) => setRepeat(e.target.value as Repeat)} className="input">
              <option value="none">Não se repete</option>
              <option value="recorrente">Recorrente</option>
              {kind === "despesa" && <option value="parcelado">Compra parcelada</option>}
            </select>
          </div>

          {activeRepeat === "recorrente" && (
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input type="checkbox" name="isVariable" checked={isVariable} onChange={(e) => setIsVariable(e.target.checked)} />
                O valor muda todo mês (luz, água, gás…)
              </label>
              <div>
                <label htmlFor="frequency" className="label">Frequência</label>
                <select id="frequency" name="frequency" defaultValue="mensal" className="input">
                  {FREQUENCIES.map((f: Frequency) => (
                    <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="endDate" className="label">Termina em (opcional)</label>
                <input id="endDate" name="endDate" type="date" className="input" />
              </div>
              {date < defaultDate && (
                <p className="col-span-2 text-xs text-error">
                  Com início no passado, as ocorrências que já venceram ficam Em atraso até você efetivá-las ou pulá-las.
                </p>
              )}
              {isVariable && (
                <fieldset className="col-span-2">
                  <legend className="label">Valores dos últimos meses (opcional)</legend>
                  <p className="mb-2 text-xs text-on-surface-variant">
                    Meses anteriores ao atual. Preencha só os que souber. Ajuda a prever desde o primeiro dia; não cria lançamentos nem muda o saldo.
                  </p>
                  <SeedFields
                    slots={6}
                    months={Array.from({ length: 6 }, (_, i) => shiftMonth(defaultDate.slice(0, 7), i - 6))}
                  />
                </fieldset>
              )}
            </div>
          )}

          {activeRepeat === "parcelado" && (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="installments" className="label">Nº de parcelas</label>
                <input id="installments" name="installments" type="number" min={2} max={120} defaultValue={6} required className="input" />
              </div>
              <div>
                <label htmlFor="firstNo" className="label">Parcela inicial</label>
                <input
                  id="firstNo"
                  name="firstNo"
                  type="number"
                  min={1}
                  max={120}
                  defaultValue={1}
                  onChange={(e) => {
                    const no = Number(e.target.value) || 1;
                    setFirstNo(no);
                    if (no > 1) setAmountMode("parcela");
                  }}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="amountMode" className="label">Valor informado</label>
                <select
                  id="amountMode"
                  name="amountMode"
                  value={firstNo > 1 ? "parcela" : amountMode}
                  onChange={(e) => setAmountMode(e.target.value as "parcela" | "total")}
                  className="input"
                >
                  <option value="parcela">Por parcela</option>
                  {firstNo === 1 && <option value="total">Total da compra</option>}
                </select>
              </div>
              {firstNo > 1 && (
                <p className="col-span-3 text-xs text-on-surface-variant">
                  Compra em andamento: só as parcelas da {firstNo}ª em diante serão lançadas. Informe o vencimento da 1ª parcela da compra original{date ? `; a ${firstNo}ª cai em ${formatDateBR(addMonthsClamped(date, firstNo - 1))}` : ""}.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {warnings.map((w) => (
        <p key={w} role="status" className="rounded-lg border border-warning/30 bg-warning-container px-3.5 py-2.5 text-xs font-semibold text-on-warning-container">⚠ {w}</p>
      ))}
      {state?.error && <p className="error">{state.error}</p>}
      <div className="form-footer">
        <button type="submit" disabled={pending || closing} className="btn btn-primary min-h-11 w-full">
          {pending
            ? "Salvando…"
            : existing || occurrence
              ? "Salvar alterações"
              : activeRepeat === "recorrente"
                ? "Criar recorrência"
                : activeRepeat === "parcelado"
                  ? "Criar compra parcelada"
                  : "Adicionar lançamento"}
        </button>
      </div>
    </form>
  );
}
