import Link from "next/link";
import { effectuateTransaction, removeTransaction } from "@/app/actions/transactions";
import type { Transaction } from "@/lib/repos/transactions";
import { daysBetween, todayISO } from "@/lib/dates";
import { CEDULA_BG } from "@/lib/account-colors";
import { isOverdue } from "@/lib/projection";
import { Amount } from "./amount";
import { FormLink } from "./form-link";
import { RowMenu } from "./row-menu";
import { RowIdentity, RowLink, signedCents } from "./transaction-list";

const icon = "material-symbols-outlined";

/** Linha da lista de Lançamentos: o estado normal (efetivado) fica sem marca; só Previsto e Em atraso aparecem. */
export function FeedRow({ t }: { t: Transaction }) {
  const today = todayISO();
  const overdue = isOverdue(t, today);
  const planned = t.status === "previsto";
  const isInvoice = t.invoiceCardId !== null;
  const isCardPurchase = t.accountKind === "cartao" && !isInvoice;
  const isTransfer = t.kind === "transferencia";
  const href = isInvoice
    ? `/cartoes/${t.invoiceCardId}#fatura-${t.invoiceClosing}`
    : t.isVirtual
      ? `/agenda/ocorrencia/${t.recurrenceId}/${t.occurrenceDate}`
      : `/lancamentos/${t.id}`;
  const overdueDays = overdue ? daysBetween(t.overdueSince ?? t.date, today) : 0;
  const cents = isInvoice ? -t.amountCents : isTransfer ? t.amountCents : signedCents(t);
  // Verde só para o que entra; saída é tinta (o vermelho fica para atraso e saldo negativo); transferência não é entrada nem saída.
  const amountTone = isTransfer
    ? "font-semibold text-secondary"
    : cents > 0
      ? "font-bold text-income"
      : isInvoice && overdue
        ? "font-bold text-error"
        : "font-semibold text-on-surface";

  const rowTone = overdue ? "bg-error-container/10" : "";
  const hasIconTile = isInvoice || isTransfer || Boolean(t.categoryIcon);
  const tile = overdue
    ? "bg-error-container/20 text-error"
    : t.kind === "receita"
      ? "bg-income/10 text-income"
      : isTransfer
        ? "bg-surface-container-highest text-secondary"
        : "bg-surface-container-highest text-on-surface-variant";
  const pill = "whitespace-nowrap rounded-full px-2 py-0.5 font-label-sm text-label-sm";
  const payLabel = t.kind === "receita" ? "Receber" : "Pagar";
  const confirmClass = overdue
    ? "bg-primary-container text-on-primary shadow-sm hover:opacity-95"
    : "bg-surface-container text-primary hover:bg-primary-container hover:text-on-primary";
  const confirmBase = `flex items-center gap-1 rounded-lg px-3 py-2 font-label-md text-label-md font-semibold transition-colors max-sm:min-h-11 ${confirmClass}`;
  const confirmText = overdue ? "Confirmar" : payLabel;
  const confirmIcon = overdue ? "check" : t.kind === "receita" ? "input" : "payments";
  // O nome acessível começa pelo texto que se vê no botão (WCAG 2.5.3).
  const confirmName = `${confirmText} ${t.description}`;
  // Só a linha com botão de confirmar leva valor e ações para uma segunda linha no celular; as demais cabem numa.
  const hasConfirm = !isCardPurchase && planned;
  const hasInstallment = t.installmentNo !== null && t.installmentTotal !== null;

  return (
    <li className={`flex flex-wrap items-center justify-between gap-y-1 px-3 py-3 transition-colors hover:bg-surface-container-low sm:flex-nowrap ${rowTone}`}>
      {/* No celular, só a linha com botão de confirmar desce valor e ações para a segunda linha, sob a descrição. */}
      <div className={`flex min-w-0 flex-1 items-center gap-3.5 ${hasConfirm ? "max-sm:basis-full" : ""}`}>
        {/* Com ícone de categoria, um ladrilho; sem ele, só o filete na cor da conta (a coluna mantém o alinhamento). */}
        <div className="flex h-10 w-10 shrink-0 items-center justify-center" aria-hidden>
          {hasIconTile ? (
            <div className={`flex h-10 w-10 items-center justify-center rounded-lg text-lg ${tile} ${planned && !overdue ? "opacity-70" : ""}`}>
              {isInvoice ? <span className={`${icon} text-headline-md`}>credit_score</span> : isTransfer ? <span className={`${icon} text-headline-md`}>sync_alt</span> : t.categoryIcon}
            </div>
          ) : (
            <span className={`h-8 w-1 rounded-full ${CEDULA_BG[t.accountKind]} ${planned ? "opacity-50" : ""}`} />
          )}
        </div>
        <RowLink href={href} isInvoice={isInvoice} className="flex min-w-0 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="max-w-full truncate font-headline-md text-body-md font-semibold text-on-surface">{t.description}</span>
            {isTransfer ? (
              <span className={`${pill} bg-surface-container-high font-semibold text-secondary`}>Transferência</span>
            ) : (
              t.categoryName && <span className={`${pill} bg-surface-container-high text-on-surface-variant`}>{t.categoryName}</span>
            )}
            {overdue && (
              <span className="flex items-center gap-1 whitespace-nowrap rounded-full bg-error-container/50 px-2.5 py-0.5 font-label-sm text-label-sm font-bold text-error">
                <span aria-hidden className={`${icon} text-[13px]`}>schedule</span> Em atraso
              </span>
            )}
          </span>
          {/* Uma linha só, em texto leve: onde, qual parcela e o que merece atenção. A data já está no cabeçalho do dia. */}
          <span className="flex flex-wrap items-center gap-x-1.5 font-label-sm text-label-sm font-medium text-on-surface-variant">
            {isTransfer ? (
              <span className="flex items-center gap-1">
                {t.accountName}
                <span aria-hidden className={`${icon} text-[13px]`}>arrow_forward</span>
                {t.toAccountName}
              </span>
            ) : (
              <span>{t.accountName}</span>
            )}
            {hasInstallment && <span>· {t.installmentNo}/{t.installmentTotal}</span>}
            {t.recurrenceId !== null && <span>· Recorrente</span>}
            {t.isEstimate && planned && (
              <>
                <span aria-hidden>·</span>
                <span title={t.estimateNote ?? undefined}>Estimado</span>
              </>
            )}
            {!isTransfer && !isInvoice && !t.categoryName && <span className="text-primary underline decoration-dotted underline-offset-2">· Categorizar</span>}
            {overdue && (
              <span className="font-semibold text-error">
                · venceu há {overdueDays} {overdueDays === 1 ? "dia" : "dias"}
              </span>
            )}
          </span>
        </RowLink>
      </div>

      {/* Com confirmar, no celular: valor sob a descrição (à esquerda) e as ações à direita. */}
      <div className={`flex shrink-0 items-center gap-3 pl-3 ${hasConfirm ? "max-sm:w-full max-sm:justify-between max-sm:pl-[54px]" : ""}`}>
        <div className={`text-right ${hasConfirm ? "max-sm:text-left" : ""}`} data-testid="linha-valor">
          <div className={`font-headline-md text-body-lg tracking-tight ${amountTone}`}>
            {cents > 0 && !isTransfer && "+"}
            <Amount cents={cents} />
          </div>
          {planned && <div className="font-label-sm text-label-sm text-on-surface-variant">Previsto</div>}
        </div>

        <div className="flex items-center gap-3">
          {hasConfirm &&
            (t.isEstimate && t.recurrenceId !== null && t.occurrenceDate !== null ? (
              // Valor variável: o real é informado na página da ocorrência, nunca pago em silêncio pela estimativa.
              <FormLink href={`/agenda/ocorrencia/${t.recurrenceId}/${t.occurrenceDate}?pago=1`} className={confirmBase} aria-label={confirmName}>
                <span aria-hidden className={`${icon} text-[15px]`}>{confirmIcon}</span>
                <span>{confirmText}</span>
              </FormLink>
            ) : (
              <form action={effectuateTransaction}>
                <RowIdentity t={t} />
                <button className={confirmBase} aria-label={confirmName}>
                  <span aria-hidden className={`${icon} text-[15px]`}>{confirmIcon}</span>
                  <span>{confirmText}</span>
                </button>
              </form>
            ))}

          {!isInvoice ? (
            <RowMenu label={t.description} editHref={href} skipping={t.isVirtual}>
              <form action={removeTransaction}>
                <RowIdentity t={t} />
                <button
                  className="rounded-lg bg-error-container px-4 py-2 font-label-md text-label-md font-semibold text-on-error-container transition-colors hover:opacity-90 max-sm:min-h-11"
                  aria-label={`${t.isVirtual ? "Pular" : "Excluir"} ${t.description}`}
                >
                  {t.isVirtual ? "Pular ocorrência" : "Excluir lançamento"}
                </button>
              </form>
            </RowMenu>
          ) : (
            <Link href={href} aria-label={`Abrir fatura ${t.description}`} className="flex h-9 w-9 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface max-sm:h-11 max-sm:w-11">
              <span aria-hidden className={icon}>chevron_right</span>
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}
