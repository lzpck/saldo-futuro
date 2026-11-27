import Link from "next/link";
import type { ReactNode } from "react";
import { FormLink } from "@/components/form-link";
import { PageHeader, PageShell, PANEL, PRIMARY_ACTION } from "@/components/page-shell";
import { ProjectionChart } from "@/components/projection-chart";
import { dailyAllowance } from "@/lib/daily-allowance";
import { getDb } from "@/lib/db/connection";
import { formatDateBR, monthBounds, monthLabel, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { addDays, dailyBalances, lowestBalance, openItems } from "@/lib/projection";
import { benefitBalanceCents, isBenefit, isCard, isSavings, isSpendable, listAccounts, savedBalanceCents, totalBalanceCents } from "@/lib/repos/accounts";
import { loadSchedule } from "@/lib/repos/schedule";
import { listTransactions, type Transaction } from "@/lib/repos/transactions";
import { verdict } from "@/lib/verdict";

/** Janela da projeção: sempre estes dias a partir de hoje, não até o fim do mês. */
const PROJECTION_DAYS = 30;
/** Quantos compromissos a lista de próximos dias mostra; o resto vira "+N". */
const MAX_EVENTS = 4;
const monthName = (ym: string) => monthLabel(ym).split(" de ")[0];
const weekday = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const w = new Date(y, m - 1, d).toLocaleDateString("pt-BR", { weekday: "short" }).replace(/\./g, "");
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const shortDate = (iso: string) => formatDateBR(iso).slice(0, 5);
/** Valor com o sinal do fluxo: despesa negativa, receita positiva, transferência neutra. */
const flow = (t: Transaction) => (t.kind === "despesa" ? -t.amountCents : t.amountCents);

const icon = "material-symbols-outlined";
const SECONDARY_ACTION =
  "flex items-center gap-2 rounded-lg border border-outline-variant px-4 py-2 font-headline-md text-body-md text-on-surface transition-colors hover:bg-surface-container-high";

/** Linha de uma lista de valores: rótulo (com ícone e nota opcionais) à esquerda, valor à direita. */
function Line({ label, note, glyph, children }: { label: string; note?: string; glyph?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="flex min-w-0 items-center gap-2 text-on-surface-variant">
        {glyph && <span aria-hidden className={`${icon} text-[20px]`}>{glyph}</span>}
        <span className="truncate">{label}</span>
        {note && <span className="font-label-md text-label-md font-normal">· {note}</span>}
      </dt>
      <dd className="shrink-0 font-semibold text-on-surface">{children}</dd>
    </div>
  );
}

export default function DashboardPage() {
  const db = getDb();
  const everything = listAccounts(db);
  const accounts = everything.filter(isSpendable);
  const savings = everything.filter(isSavings);
  const benefits = everything.filter(isBenefit);
  const cards = everything.filter(isCard);
  const total = totalBalanceCents(accounts);
  const saved = savedBalanceCents(savings);
  const today = todayISO();
  const month = today.slice(0, 7);
  const monthTx = listTransactions(db, { from: `${month}-01`, to: `${month}-31` }).filter((t) => t.status === "efetivado");
  const income = monthTx.filter((t) => t.kind === "receita").reduce((s, t) => s + t.amountCents, 0);
  const expense = monthTx.filter((t) => t.kind === "despesa").reduce((s, t) => s + t.amountCents, 0);

  const { to: monthEnd } = monthBounds(month);
  const horizon = 14;
  // A projeção olha sempre 30 dias à frente, a partir de hoje.
  const projectionEnd = addDays(today, PROJECTION_DAYS);
  // As faturas olham 400 dias à frente; a mesma leitura da agenda serve às duas coisas.
  const { transactions: scheduled, invoicesByCard } = loadSchedule(db, projectionEnd, today, addDays(today, 400));
  const open = openItems(scheduled, today, horizon);
  const days = dailyBalances({
    accounts: accounts.map((a) => ({ id: a.id, initialBalanceCents: a.initialBalanceCents })),
    transactions: scheduled,
    today,
    from: today,
    to: projectionEnd,
  });
  // Primeira fatura com valor em aberto de cada cartão.
  const nextInvoice = new Map(cards.map((c) => [c.id, invoicesByCard.get(c.id)?.find((i) => i.remainingCents > 0)]));
  const endOfMonth = days.find((d) => d.date === monthEnd) ?? days.at(-1);
  const low = lowestBalance(days);
  const allowance = dailyAllowance(days, monthEnd);

  if (everything.length === 0) {
    return (
      <PageShell>
        <div className={`${PANEL} mx-auto mt-6 max-w-md text-center`}>
          <h1 className="font-headline-xl text-headline-xl tracking-tight">Bem-vindo ao Saldo Futuro</h1>
          <p className="mt-2 font-body-md text-body-md text-on-surface-variant">
            Comece cadastrando sua primeira conta, com o saldo que ela tem hoje. Com ela, o Saldo Futuro mostra se o dinheiro chega ao fim do mês e quanto dá para gastar por dia.
          </p>
          <Link href="/contas/nova" className={`${PRIMARY_ACTION} mt-5 justify-center`}>
            Criar primeira conta
          </Link>
        </div>
      </PageShell>
    );
  }

  const lowest = low?.endBalanceCents ?? total;
  const state = verdict(lowest, total);
  const firstNegative = days.find((d) => d.endBalanceCents < 0);
  const dueTotal = [...nextInvoice.values()].reduce((sum, i) => sum + (i?.remainingCents ?? 0), 0);
  const withBalance = accounts.filter((a) => a.balanceCents !== 0);
  const allEvents = [...open.overdue, ...open.upcoming.filter((t) => t.date <= addDays(today, 7))];
  const events = allEvents.slice(0, MAX_EVENTS);
  const overdueIds = new Set(open.overdue.map((t) => t.id));
  const lowDate = low?.date ?? today;

  return (
    <PageShell>
      <PageHeader
        title="Resumo Geral"
        subtitle={monthLabel(month)}
        actions={
          <>
            <Link href="/simular" className={SECONDARY_ACTION}>
              <span aria-hidden className={`${icon} text-body-lg`}>calculate</span>
              <span>Simular compra</span>
            </Link>
            {/* No celular o lançamento é o botão flutuante; aqui, só a partir do md. */}
            <FormLink href="/lancamentos/novo" className={`${PRIMARY_ACTION} max-md:hidden`}>
              <span aria-hidden className={`${icon} text-body-lg font-bold`}>add</span>
              <span>Novo Lançamento</span>
            </FormLink>
          </>
        }
      />

      <section className={`${PANEL} ${state === "deficit" ? "border border-error/40" : ""}`} aria-labelledby="veredito">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl" role={state === "deficit" ? "alert" : undefined}>
            <h2 id="veredito" className="font-headline-xl text-headline-xl tracking-tight">
              {state === "deficit" ? (
                <>Faltam <span className="text-error">{formatBRL(-lowest)}</span> em {shortDate(lowDate)}</>
              ) : state === "tight" ? (
                "Fica no azul, mas sem folga"
              ) : (
                `Você fica no azul até ${shortDate(projectionEnd)}`
              )}
            </h2>
            <p className="mt-2 font-body-md text-body-md text-on-surface-variant">
              {state === "deficit" ? (
                <>
                  Seu saldo de hoje é {formatBRL(total)} e fica negativo a partir de {shortDate(firstNegative?.date ?? lowDate)}.
                  {dueTotal > 0 && <> As faturas em aberto somam {formatBRL(dueTotal)}.</>}
                </>
              ) : (
                <>Menor saldo previsto: {formatBRL(lowest)} em {shortDate(lowDate)}.</>
              )}
            </p>
            {state === "deficit" && (
              <div className="mt-4 flex flex-wrap items-center gap-3">
                {savings.length > 0 && (
                  <FormLink href={`/lancamentos/novo?conta=${savings[0].id}`} className={PRIMARY_ACTION}>
                    <span aria-hidden className={`${icon} text-body-lg`}>sync_alt</span>
                    <span>Transferir da {savings[0].name}</span>
                  </FormLink>
                )}
                <Link href="/agenda" className={SECONDARY_ACTION}>
                  <span>Ver agenda</span>
                  <span aria-hidden className={`${icon} text-body-lg`}>arrow_forward</span>
                </Link>
              </div>
            )}
          </div>

          {allowance && (
            <div className="shrink-0 lg:text-right" aria-label="Pode gastar por dia">
              <p className="font-label-md text-label-md text-on-surface-variant">Pode gastar por dia</p>
              <p data-testid="pode-gastar" className={`text-4xl font-extrabold tracking-tight md:text-5xl ${allowance.perDayCents > 0 ? "text-on-surface" : "text-error"}`}>
                {formatBRL(allowance.perDayCents)}
              </p>
              <p className="mt-1 max-w-64 font-body-sm text-body-sm text-on-surface-variant lg:ml-auto">
                {allowance.lowestCents > 0
                  ? `Menor saldo previsto até ${shortDate(allowance.untilDate)}, dividido pelos ${allowance.daysCount} dias que faltam.`
                  : `Sem folga: o saldo previsto chega a ${formatBRL(allowance.lowestCents)} em ${shortDate(allowance.lowestDate)}.`}
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 border-t border-outline-variant/20 pt-5">
          <ProjectionChart days={days} />
        </div>
      </section>

      <section className={PANEL} aria-labelledby="proximos-dias">
        <div className="mb-2 flex items-center justify-between gap-4">
          <h2 id="proximos-dias" className="font-headline-md text-headline-md text-on-surface">Próximos 7 dias</h2>
          <Link href="/agenda" className="font-label-md text-label-md text-primary hover:underline">
            Abrir agenda
          </Link>
        </div>
        {events.length === 0 ? (
          <p className="py-4 font-body-md text-body-md text-on-surface-variant">Nada em atraso nem previsto para os próximos 7 dias.</p>
        ) : (
          <ul className="divide-y divide-outline-variant/20">
            {events.map((t) => {
              const incoming = t.kind === "receita";
              const late = overdueIds.has(t.id);
              const badge = late ? "Em atraso" : t.invoiceCardId !== null ? "Fatura" : null;
              return (
                <li key={t.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-x-4 py-3 md:grid-cols-[6rem_minmax(0,1fr)_auto]">
                  <span className="font-label-md text-label-md text-on-surface-variant">
                    {shortDate(t.date)}
                    <span className="block font-normal">{weekday(t.date)}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-body-md text-body-md font-semibold text-on-surface">{t.description}</span>
                    <span className="block truncate font-body-sm text-body-sm text-on-surface-variant">
                      {t.categoryName ?? t.accountName}
                      {badge && (
                        <span className={`ml-2 rounded px-1.5 py-0.5 font-label-md text-label-md ${late ? "bg-error/10 text-error" : "bg-surface-container-high text-on-surface-variant"}`}>{badge}</span>
                      )}
                    </span>
                  </span>
                  <span className={`text-right font-body-lg text-body-lg font-bold ${incoming ? "text-primary" : "text-on-surface"}`}>
                    {incoming ? "+" : ""}
                    {formatBRL(flow(t))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {allEvents.length > events.length && (
          <Link href="/agenda" className="mt-2 inline-block font-label-md text-label-md text-primary hover:underline">
            +{allEvents.length - events.length} {allEvents.length - events.length === 1 ? "compromisso" : "compromissos"} na agenda
          </Link>
        )}
      </section>

      <section className={`${PANEL} grid gap-x-12 gap-y-8 lg:grid-cols-2`} aria-label="Saldo e mês">
        <div>
          <h2 className="font-label-md text-label-md text-on-surface-variant">Saldo total</h2>
          <p data-testid="saldo-total" className="mt-1 text-3xl font-bold tracking-tight text-on-surface">{formatBRL(total)}</p>
          {withBalance.length > 0 && (
            <ul aria-label="Saldo por conta" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-body-sm text-body-sm text-on-surface-variant">
              {withBalance.map((a) => (
                <li key={a.id}>
                  {a.name} <span className="font-semibold text-on-surface">{formatBRL(a.balanceCents)}</span>
                </li>
              ))}
            </ul>
          )}
          <dl className="mt-4 divide-y divide-outline-variant/20 font-body-md text-body-md">
            <Line label="Previsto para o fim do mês" glyph="event">{formatBRL(endOfMonth?.endBalanceCents ?? total)}</Line>
            {benefits.length > 0 && (
              <Line label={`Benefício (${benefits[0].name})`} note="uso restrito" glyph="restaurant">{formatBRL(benefitBalanceCents(benefits))}</Line>
            )}
            {savings.length > 0 && (
              <Line label={savings[0].name} note="guardado" glyph="savings">{formatBRL(saved)}</Line>
            )}
          </dl>
        </div>

        <div>
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-label-md text-label-md text-on-surface-variant">{monthName(month)} até hoje</h2>
            <Link href={`/relatorios?mes=${month}`} className="inline-flex items-center gap-1 font-label-md text-label-md text-primary hover:underline">
              Ver relatório
              <span aria-hidden className={`${icon} text-[16px]`}>arrow_forward</span>
            </Link>
          </div>
          <dl className="mt-1 divide-y divide-outline-variant/20 font-body-md text-body-md">
            <Line label="Receitas"><span className="text-primary">+{formatBRL(income)}</span></Line>
            <Line label="Despesas">-{formatBRL(expense)}</Line>
          </dl>
        </div>
      </section>

      <FormLink
        href="/lancamentos/novo"
        aria-label="Novo Lançamento"
        className="fixed bottom-20 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-on-primary shadow-xl shadow-primary/20 transition-all hover:scale-105 active:scale-95 md:hidden"
      >
        <span aria-hidden className={`${icon} text-[28px] font-bold`}>add</span>
      </FormLink>
    </PageShell>
  );
}
