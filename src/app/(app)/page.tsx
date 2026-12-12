import Link from "next/link";
import type { ReactNode } from "react";
import { FormLink } from "@/components/form-link";
import { PageHeader, PageShell, PANEL, PRIMARY_ACTION } from "@/components/page-shell";
import { ProjectionChart } from "@/components/projection-chart";
import { getDb } from "@/lib/db/connection";
import { daysBetween, formatDateBR, monthLabel, todayISO } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { addDays, dailyBalances, deltaForAccount, lowestBalance, openItems } from "@/lib/projection";
import { isCard, isSavings, isSpendable, listAccounts, totalBalanceCents, type AccountWithBalance } from "@/lib/repos/accounts";
import { loadSchedule } from "@/lib/repos/schedule";
import { listTransactions, type Transaction } from "@/lib/repos/transactions";
import { verdict } from "@/lib/verdict";

/** Janela da projeção: sempre estes dias a partir de hoje, não até o fim do mês. */
const PROJECTION_DAYS = 30;
/** Quantos dias já vividos o gráfico mostra antes de hoje, para separar o que aconteceu do que é previsto. */
const HISTORY_DAYS = 7;
/** Quantos compromissos a lista de vencimentos mostra; o resto vira "+N". */
const MAX_EVENTS = 5;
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
/** Título de seção: o mesmo estilo em todas as seções da página. */
const SECTION_TITLE = "text-body-md font-bold text-on-surface";
const SECONDARY_ACTION =
  "flex min-h-11 items-center gap-2 rounded-lg border border-outline-variant bg-white px-4 py-2 text-body-md font-bold text-on-surface transition-colors hover:bg-surface-container-high";
/** Link de texto pequeno com alvo de toque de 44 px. */
const TEXT_LINK = "inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap text-label-md font-bold text-primary hover:underline";

/** Linha de uma lista de valores: rótulo (com ícone e nota opcionais) à esquerda, valor à direita. */
function Line({ label, note, glyph, children }: { label: string; note?: string; glyph?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="flex min-w-0 items-center gap-2 text-on-surface-variant">
        {glyph && <span aria-hidden className={`${icon} text-[20px]`}>{glyph}</span>}
        <span className="truncate">{label}</span>
        {note && <span className="shrink-0 whitespace-nowrap text-label-md font-medium">· {note}</span>}
      </dt>
      <dd className="shrink-0 font-semibold text-on-surface">{children}</dd>
    </div>
  );
}


/** Quantas cédulas cabem na faixa do Resumo; o resto vai para a tela de Contas. */
const MAX_CEDULAS = 4;
const KIND_SHORT: Record<string, string> = { corrente: "Conta corrente", carteira: "Carteira", beneficio: "Benefício", caixinha: "Caixinha", cartao: "Cartão" };
const KIND_ICON: Record<string, string> = { corrente: "account_balance", carteira: "wallet", beneficio: "restaurant", caixinha: "savings", cartao: "credit_card" };

/** Conta, benefício ou caixinha como uma cédula: a cor é a do tipo de conta. */
function Cedula({ account, solo }: { account: AccountWithBalance; solo?: boolean }) {
  return (
    // Largura fixa no desktop para os dois grupos caberem lado a lado; sozinha, a cédula ocupa a linha inteira no celular.
    <Link href={`/lancamentos?conta=${account.id}`} className={`cedula cedula-${account.kind} flex min-h-[104px] flex-col justify-between p-4 transition-transform hover:-translate-y-0.5 focus-visible:outline-offset-4 lg:w-56 ${solo ? "max-lg:col-span-2" : ""}`}>
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate text-body-md font-bold">{account.name}</span>
          <span className="block truncate text-label-md font-semibold text-white">{KIND_SHORT[account.kind]}</span>
        </span>
        <span aria-hidden className={`${icon} flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/18 text-[18px]`}>{KIND_ICON[account.kind]}</span>
      </span>
      <span className="text-xl font-extrabold tracking-tight md:text-headline-lg">{formatBRL(account.balanceCents)}</span>
    </Link>
  );
}

export default function DashboardPage() {
  const db = getDb();
  const everything = listAccounts(db);
  const accounts = everything.filter(isSpendable);
  const savings = everything.filter(isSavings);
  const cards = everything.filter(isCard);
  const total = totalBalanceCents(accounts);
  const today = todayISO();
  const month = today.slice(0, 7);
  const monthTx = listTransactions(db, { from: `${month}-01`, to: `${month}-31` }).filter((t) => t.status === "efetivado");
  const income = monthTx.filter((t) => t.kind === "receita").reduce((s, t) => s + t.amountCents, 0);
  const expense = monthTx.filter((t) => t.kind === "despesa").reduce((s, t) => s + t.amountCents, 0);
  // "Outros" e o que está sem categoria não dizem para onde o dinheiro foi: ficam fora do ranking.
  const byCategory = new Map<string, number>();
  for (const t of monthTx) {
    if (t.kind !== "despesa" || !t.categoryName || t.categoryName === "Outros") continue;
    byCategory.set(t.categoryName, (byCategory.get(t.categoryName) ?? 0) + t.amountCents);
  }
  const topCategories = [...byCategory].sort((a, b) => b[1] - a[1]).slice(0, 3);

  const horizon = 14;
  // A projeção olha sempre 30 dias à frente, a partir de hoje.
  const projectionEnd = addDays(today, PROJECTION_DAYS);
  // As faturas olham 400 dias à frente; a mesma leitura da agenda serve às duas coisas.
  const { transactions: scheduled, invoicesByCard } = loadSchedule(db, projectionEnd, today, addDays(today, 400));
  const open = openItems(scheduled, today, horizon);
  // O gráfico mostra também os últimos dias (linha cheia); veredito, menor saldo e déficit olham só de hoje em diante.
  const chartDays = dailyBalances({
    accounts: accounts.map((a) => ({ id: a.id, initialBalanceCents: a.initialBalanceCents })),
    transactions: scheduled,
    today,
    from: addDays(today, -HISTORY_DAYS),
    to: projectionEnd,
  });
  const days = chartDays.filter((d) => d.phase !== "real");
  // O que move o saldo em cada dia, para a legenda do gráfico: o efeito de cada lançamento nas contas do Saldo total.
  // As faturas do dia entram somadas e o resto por nome, para o valor da legenda fechar com a queda que o gráfico mostra.
  const impact = (t: Transaction) => accounts.reduce((sum, a) => sum + deltaForAccount(t, a.id), 0);
  const movesByDay = new Map<string, Transaction[]>();
  for (const t of scheduled) {
    if (t.status !== "previsto" || impact(t) === 0) continue;
    const day = t.date < today ? today : t.date;
    movesByDay.set(day, [...(movesByDay.get(day) ?? []), t]);
  }
  const eventNames = Object.fromEntries(
    [...movesByDay].map(([day, txs]) => {
      // Um lançamento só: o valor já está na legenda, falta só o nome.
      if (txs.length === 1) return [day, txs[0].description];
      const money = (list: Transaction[]) => formatBRL(Math.abs(list.reduce((s, t) => s + impact(t), 0)));
      const invoices = txs.filter((t) => t.invoiceCardId !== null);
      const others = txs.filter((t) => t.invoiceCardId === null).sort((a, b) => Math.abs(impact(b)) - Math.abs(impact(a)));
      const rest = others.slice(2);
      const parts = [
        ...(invoices.length ? [`${invoices.length === 1 ? invoices[0].description : `${invoices.length} faturas`} ${money(invoices)}`] : []),
        ...others.slice(0, 2).map((t) => `${t.description} ${money([t])}`),
        ...(rest.length ? [`outros ${rest.length} ${money(rest)}`] : []),
      ];
      return [day, parts.join(", ")];
    }),
  );
  // Primeira fatura com valor em aberto de cada cartão.
  const nextInvoice = new Map(cards.map((c) => [c.id, invoicesByCard.get(c.id)?.find((i) => i.remainingCents > 0)]));
  const low = lowestBalance(days);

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
  const negativeDate = days.find((d) => d.endBalanceCents < 0)?.date ?? low?.date ?? today;
  const negativeIn = daysBetween(today, negativeDate);
  const dueTotal = [...nextInvoice.values()].reduce((sum, i) => sum + (i?.remainingCents ?? 0), 0);
  // Faturas além do horizonte da lista não viram linha: entram numa só ("+N faturas · R$ X até dd/mm").
  const laterInvoices = [...nextInvoice.values()].flatMap((i) => (i && i.dueDate > addDays(today, horizon) ? [i] : []));
  const laterTotal = laterInvoices.reduce((sum, i) => sum + i.remainingCents, 0);
  const laterEnd = laterInvoices.map((i) => i.dueDate).sort().at(-1);
  const allEvents = [...open.overdue, ...open.upcoming];
  const events = allEvents.slice(0, MAX_EVENTS);
  const overdueIds = new Set(open.overdue.map((t) => t.id));
  const lowDate = low?.date ?? today;
  // Contas com dinheiro, da maior para a menor; cartão aparece nos vencimentos e saldo zero não ocupa lugar.
  const cedulas = everything.filter((a) => !isCard(a) && a.balanceCents !== 0).sort((a, b) => b.balanceCents - a.balanceCents);
  const countedCedulas = cedulas.filter(isSpendable);
  // O limite vale só para o grupo de fora do Saldo total: as contas que o compõem aparecem todas.
  const apartAll = cedulas.filter((a) => !isSpendable(a));
  const apartCap = Math.max(MAX_CEDULAS - countedCedulas.length, 2);
  const apartCedulas = apartAll.slice(0, apartAll.length > apartCap ? apartCap - 1 : apartCap);
  const hiddenCedulas = apartAll.length - apartCedulas.length;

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

      <section className={`${PANEL} ${state === "deficit" ? "border-error/60" : ""}`} aria-labelledby="veredito">
        <div>
          <div className="max-w-2xl" role={state === "deficit" ? "alert" : undefined}>
            <h2 id="veredito" className="flex items-start gap-3 text-[28px] font-extrabold leading-9 tracking-tight md:text-[34px] md:leading-[42px]">
              {/* Estado também pelo ícone, não só pelo texto e pela cor. */}
              <span aria-hidden className={`${icon} mt-0.5 text-[32px] md:mt-1 md:text-[36px] ${state === "deficit" ? "text-error" : "text-primary"}`}>
                {state === "deficit" ? "error" : state === "tight" ? "warning" : "check_circle"}
              </span>
              <span>
                {state === "deficit" ? (
                  <>Faltam <span className="text-error">{formatBRL(-lowest)}</span> em {shortDate(lowDate)}</>
                ) : state === "tight" ? (
                  "Fica no azul, mas sem folga"
                ) : (
                  `Você fica no azul pelos próximos ${PROJECTION_DAYS} dias`
                )}
              </span>
            </h2>
            <p className="mt-2 font-body-md text-body-md text-on-surface-variant">
              {state === "deficit" ? (
                <>
                  {/* O primeiro dia negativo tem o mesmo peso do valor que falta: é a data para agir antes. */}
                  <strong className="font-bold text-error">O saldo fica negativo a partir de {shortDate(negativeDate)}</strong>
                  {" "}({negativeIn <= 0 ? "hoje" : negativeIn === 1 ? "amanhã" : `em ${negativeIn} dias`}) e chega ao pior em {shortDate(lowDate)}.
                  {dueTotal > 0 && <> As faturas em aberto somam {formatBRL(dueTotal)}.</>}
                </>
              ) : (
                <>No pior dia ({shortDate(lowDate)}), o saldo ainda fica {formatBRL(lowest)} acima de zero.</>
              )}
            </p>
            <p className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-body-md font-semibold text-on-surface-variant">
              <span>Saldo total</span>
              <span data-testid="saldo-total" className="text-headline-xl font-extrabold tracking-tight text-on-surface">{formatBRL(total)}</span>
              <span className="text-label-md font-medium">Só contas do dia a dia, sem benefício nem guardado</span>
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

        </div>
      </section>

      <section aria-labelledby="onde-esta-o-dinheiro" className="-mt-1">
        <div className="mb-1 flex items-center justify-between gap-6">
          <h2 id="onde-esta-o-dinheiro" className={SECTION_TITLE}>Onde está o dinheiro</h2>
          <Link href="/contas" className={TEXT_LINK}>
            Todas as contas
            <span aria-hidden className={`${icon} text-[16px]`}>arrow_forward</span>
          </Link>
        </div>
        {/* Quem compõe o Saldo total vem primeiro; Benefício e Guardado ficam num grupo à parte, ao lado no desktop. */}
        <div className="flex flex-col gap-5 lg:flex-row lg:flex-wrap lg:gap-x-8 lg:gap-y-5">
          {countedCedulas.length > 0 && (
            <div>
              <p className="mb-2 text-label-md font-semibold text-on-surface-variant">Compõe o Saldo total</p>
              <div className="grid grid-cols-2 gap-3 lg:flex">
                {countedCedulas.map((a) => <Cedula key={a.id} account={a} solo={countedCedulas.length === 1} />)}
              </div>
            </div>
          )}
          {apartCedulas.length > 0 && (
            <div>
              <p className="mb-2 text-label-md font-semibold text-on-surface-variant">Fora do Saldo total</p>
              <div className="grid grid-cols-2 gap-3 lg:flex">
                {apartCedulas.map((a) => <Cedula key={a.id} account={a} solo={apartCedulas.length === 1 && hiddenCedulas === 0} />)}
                {hiddenCedulas > 0 && (
                  <Link href="/contas" className="flex min-h-[104px] flex-col items-center justify-center rounded-xl border border-dashed border-outline text-center text-body-md font-bold text-primary transition-colors hover:bg-surface-container-high lg:w-40">
                    +{hiddenCedulas} {hiddenCedulas === 1 ? "conta" : "contas"}
                    <span className="text-label-md font-semibold text-on-surface-variant">Ver todas</span>
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:items-start">
        <section className={PANEL} aria-label="Projeção de saldo">
          <ProjectionChart days={chartDays} eventNames={eventNames} />
        </section>

        <section className={PANEL} aria-labelledby="vence-em-breve">
          <div className="-mt-1.5 flex items-center justify-between gap-4">
            <h2 id="vence-em-breve" className={SECTION_TITLE}>Vence em breve</h2>
            <Link href="/agenda" className={TEXT_LINK}>
              Abrir agenda
            </Link>
          </div>
          {/* Atrasados entram nesta lista, no topo. A linha de estado diz sempre se há ou não, para a ausência também ser informação. */}
          {open.overdue.length === 0 ? (
            <p className="flex items-center gap-2 text-body-sm font-semibold text-on-surface-variant">
              <span aria-hidden className={`${icon} text-[18px] text-primary`}>check_circle</span>
              Nada em atraso
            </p>
          ) : (
            <p role="status" className="flex items-center gap-2 text-body-sm font-bold text-error">
              <span aria-hidden className={`${icon} text-[18px]`}>error</span>
              {open.overdue.length} {open.overdue.length === 1 ? "lançamento em atraso" : "lançamentos em atraso"}
            </p>
          )}
          {events.length === 0 ? (
            <p className="py-3 font-body-md text-body-md text-on-surface-variant">Nada vence nos próximos {horizon} dias.</p>
          ) : (
            <ul className="divide-y divide-outline-variant/60">
              {events.map((t) => {
                const incoming = t.kind === "receita";
                const late = overdueIds.has(t.id);
                const badge = late ? "Em atraso" : t.invoiceCardId !== null ? "Fatura" : null;
                return (
                  <li key={t.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-3 py-3">
                    <span className="text-label-md font-bold text-on-surface-variant">
                      {shortDate(t.date)}
                      <span className="block font-medium">{weekday(t.date)}</span>
                    </span>
                    <span className="min-w-0">
                      <span title={t.description} className="block truncate text-body-md font-bold text-on-surface">{t.description}</span>
                      {/* O selo nunca encolhe: "Em atraso" é o sinal que importa, e só o nome da categoria trunca. */}
                      <span className="flex items-center gap-2 text-body-sm text-on-surface-variant">
                        <span className="truncate">{t.categoryName && t.categoryName !== t.description ? t.categoryName : t.accountName}</span>
                        {badge && (
                          <span className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-label-md ${late ? "bg-error-container text-on-error-container" : "bg-surface-container-high text-on-surface-variant"}`}>{badge}</span>
                        )}
                      </span>
                    </span>
                    <span className={`text-right text-body-lg font-extrabold ${incoming ? "text-income" : "text-on-surface"}`}>
                      {incoming ? "+" : ""}
                      {formatBRL(flow(t))}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {allEvents.length > events.length && (
            <Link href="/agenda" className="mt-2 inline-block text-label-md font-bold text-primary hover:underline">
              +{allEvents.length - events.length} {allEvents.length - events.length === 1 ? "compromisso" : "compromissos"} na agenda
            </Link>
          )}
          {laterEnd && (
            <p className="mt-3 border-t border-outline-variant/60 pt-3 text-body-sm text-on-surface-variant">
              Depois disso: {laterInvoices.length} {laterInvoices.length === 1 ? "fatura" : "faturas"} até {shortDate(laterEnd)}, {formatBRL(laterTotal)} no total.
            </p>
          )}
        </section>
      </div>

      <section className={PANEL} aria-label="Mês até hoje">
        <div>
          <div className="flex items-center justify-between gap-4">
            <h2 className={SECTION_TITLE}>{monthName(month)} até hoje</h2>
            <Link href={`/relatorios?mes=${month}`} className={TEXT_LINK}>
              Ver relatório
              <span aria-hidden className={`${icon} text-[16px]`}>arrow_forward</span>
            </Link>
          </div>
          <p className="text-label-md font-medium text-on-surface-variant">Só o que já foi efetivado</p>
          <dl className="mt-1 divide-y divide-outline-variant/60 text-body-md">
            <Line label="Receitas"><span className="text-income">+{formatBRL(income)}</span></Line>
            <Line label="Despesas">-{formatBRL(expense)}</Line>
            <Line label="Resultado"><span className={income - expense < 0 ? "text-error" : undefined}>{income - expense > 0 ? "+" : income - expense < 0 ? "-" : ""}{formatBRL(Math.abs(income - expense))}</span></Line>
          </dl>
          {topCategories.length > 0 && (
            <>
              <h3 className="mt-3 text-label-md font-bold text-on-surface-variant">Onde mais gastou</h3>
              <dl className="divide-y divide-outline-variant/60 text-body-md">
                {topCategories.map(([name, cents]) => <Line key={name} label={name}>-{formatBRL(cents)}</Line>)}
              </dl>
            </>
          )}
        </div>
      </section>

      <FormLink
        href="/lancamentos/novo"
        aria-label="Novo Lançamento"
        className="fixed bottom-20 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary-container text-on-primary shadow-xl transition-transform hover:scale-105 active:scale-95 md:hidden"
      >
        <span aria-hidden className={`${icon} text-[28px] font-bold`}>add</span>
      </FormLink>
    </PageShell>
  );
}
