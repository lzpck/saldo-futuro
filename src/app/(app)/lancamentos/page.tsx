import Link from "next/link";
import { Amount } from "@/components/amount";
import { FormLink } from "@/components/form-link";
import { BalanceChart } from "@/components/balance-chart";
import { ScrollToToday } from "@/components/scroll-to-today";
import { FeedRow } from "@/components/feed-row";
import { MonthStepper, PageHeader, PageShell, PRIMARY_ACTION } from "@/components/page-shell";
import { getDb } from "@/lib/db/connection";
import { formatDateBR, formatDayHeader, monthBounds, monthLabel, shiftMonth, todayISO } from "@/lib/dates";
import {
  filterTransactions,
  filtersToParams,
  hasActiveFilters,
  isSearchMode,
  paginate,
  parseFilters,
  summarize,
} from "@/lib/filters";
import { centsToInput } from "@/lib/money";
import { listedFlowCents, monthFlow } from "@/lib/month-flow";
import { addDays, dailyBalances, effectiveDate, groupByDay, isOverdue, lowestBalance, openingBalance, type DayBalance } from "@/lib/projection";
import { isCard, isSpendable, listAccounts } from "@/lib/repos/accounts";
import { listCategories } from "@/lib/repos/categories";
import { listSchedule } from "@/lib/repos/schedule";
import type { Transaction } from "@/lib/repos/transactions";
import { AccountOptions } from "@/components/account-options";
import { MoneyInput } from "@/components/money-input";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Número do resumo do topo: rótulo e valor lado a lado no celular, empilhados a partir de `sm`. */
function Stat({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 sm:flex-col sm:items-start sm:justify-start sm:gap-1">
      <dt className="font-label-md text-label-md text-on-surface-variant">{label}</dt>
      <dd className="flex items-baseline gap-2 font-headline-lg text-headline-lg">
        {children}
        {note && <span className="font-label-sm text-label-sm font-medium text-on-surface-variant">{note}</span>}
      </dd>
    </div>
  );
}

/** Célula de Entradas ou Saídas: leva ao filtro por tipo, e clicar de novo limpa. Zero fica apagado. */
function FlowLink({
  href, active, label, filterLabel, sign, tone, done, planned, none, children,
}: {
  href: string; active: boolean; label: string; filterLabel: string; sign: string; tone: string;
  done: number; planned: number; none: string; children?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-label={active ? "Mostrar todos os tipos" : filterLabel}
      className={`p-4 transition-colors hover:bg-surface-container-high focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${active ? "bg-surface-container-high" : ""}`}
    >
      <p className="font-label-md text-label-md text-on-surface-variant">{active ? `${label} (filtrando)` : label}</p>
      <p className={`mt-1 font-headline-md text-headline-md ${done === 0 ? "font-normal text-on-surface-variant" : tone}`}>
        {sign}<Amount cents={done} />
      </p>
      <p className="mt-0.5 font-label-sm text-label-sm text-on-surface-variant">
        {planned > 0 ? <>{sign} <Amount cents={planned} /> previstas</> : none}
      </p>
      {children}
    </Link>
  );
}

/** Célula da tira de totais da busca. */
function FlowCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="p-4">
      <dt className="font-label-md text-label-md text-on-surface-variant">{label}</dt>
      <dd className="mt-1 font-headline-md text-headline-md">{children}</dd>
    </div>
  );
}

export default async function TransactionsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const db = getDb();
  const today = todayISO();
  const filters = parseFilters(sp);
  const searching = isSearchMode(filters);
  const filtered = hasActiveFilters(filters);
  const month = filters.month ?? today.slice(0, 7);
  const { from, to } = monthBounds(month);
  const accountId = filters.accountId ?? undefined;
  const todayInMonth = today >= from && today <= to;

  const allAccounts = listAccounts(db, { includeArchived: true });
  const categories = listCategories(db, { includeArchived: true });
  const scope = accountId ? allAccounts.filter((a) => a.id === accountId) : allAccounts.filter((a) => !a.archived && isSpendable(a));

  // Busca sem "até": olha um ano à frente (ou só até hoje, sem previstos).
  const searchTo = filters.to ?? (filters.includePlanned ? monthBounds(shiftMonth(today.slice(0, 7), 12)).to : today);
  // Visão do mês: todo o histórico até o fim do mês, porque a projeção precisa dele para o saldo de abertura.
  const history = listSchedule(db, searching ? searchTo : to, today);
  const cash = { scope: new Set(scope.map((a) => a.id)), cardIds: new Set(allAccounts.filter(isCard).map((a) => a.id)) };
  const listed = filterTransactions(history, searching ? filters : { ...filters, from: null, to: null }, categories, today, cash);

  const search = searching ? paginate(listed, filters.page) : null;
  const searchTotals = searching ? summarize(listed) : null;
  const searchGroups: { date: string; items: Transaction[] }[] = [];
  for (const t of search?.items ?? []) {
    const last = searchGroups.at(-1);
    if (last?.date === t.date) last.items.push(t);
    else searchGroups.push({ date: t.date, items: [t] });
  }

  const groups = searching ? [] : groupByDay(listed, { today, from, to });
  // Hoje sempre aparece no mês corrente, mesmo sem lançamentos, para marcar a divisória.
  if (!searching && todayInMonth && !groups.some((g) => g.date === today)) {
    groups.push({ date: today, items: [] });
    groups.sort((a, b) => a.date.localeCompare(b.date));
  }

  // Só o filtro de conta mantém o saldo: qualquer outro deixa a lista de ser o fluxo todo.
  const showBalance = !searching && !filters.categoryId && !filters.kind && !filters.status && filters.includePlanned;
  const accountsInScope = scope.map((a) => ({ id: a.id, initialBalanceCents: a.initialBalanceCents }));
  const openingCents = showBalance ? openingBalance({ accounts: accountsInScope, transactions: history, today, from }) : 0;
  const days: DayBalance[] = showBalance
    ? dailyBalances({
        accounts: scope.map((a) => ({ id: a.id, initialBalanceCents: a.initialBalanceCents })),
        transactions: history,
        today,
        from,
        to,
      })
    : [];
  const balanceOf = new Map(days.map((d) => [d.date, d]));
  const prevBalance = new Map(days.map((d, i) => [d.date, i > 0 ? days[i - 1].endBalanceCents : undefined]));

  const projected = days.filter((d) => d.phase !== "real");
  const low = lowestBalance(projected.length ? projected : days);
  // Sem queda no mês, o menor ponto é só o saldo de abertura, e não uma data de aperto.
  const lowIsOpening = low !== undefined && !todayInMonth && low.endBalanceCents === openingCents;
  const endOfMonth = days.at(-1);

  const monthItems = listed.filter((t) => t.date >= from && t.date <= to);
  // Todos os cards usam a régua de caixa e o escopo do saldo (ADR 0005): fecham entre si e com o saldo.
  const { entradas, saidas, foraDoSaldo, resultado } = monthFlow({ transactions: listed, today, from, to, ...cash });
  const outsideCents = foraDoSaldo.done + foraDoSaldo.planned;
  const resultCents = resultado.done + resultado.planned;
  const futureMonth = month > today.slice(0, 7);
  // Só compra de cartão fora do escopo: filtrando pelo próprio cartão, ela já é Saída e não "sai na fatura".
  const cardPurchasesCents = listed
    .filter((t) => {
      const day = effectiveDate(t, today);
      return t.kind === "despesa" && cash.cardIds.has(t.accountId) && !cash.scope.has(t.accountId) && day >= from && day <= to;
    })
    .reduce((sum, t) => sum + t.amountCents, 0);

  const onlyFuture = first(sp.futuros) === "1";
  const hideTransfers = first(sp.semtransf) === "1";
  const build = (over: Partial<typeof filters> = {}, flags: { futuros?: boolean; semtransf?: boolean; semcat?: boolean } = {}) => {
    const q = filtersToParams({ ...filters, ...over });
    if (flags.futuros ?? onlyFuture) q.set("futuros", "1");
    if (flags.semtransf ?? hideTransfers) q.set("semtransf", "1");
    if (flags.semcat ?? first(sp.semcat) === "1") q.set("semcat", "1");
    return `/lancamentos?${q}`;
  };
  const link = (m: string) => build({ month: m });
  const pageLink = (n: number) => {
    const q = filtersToParams(filters);
    q.set("pagina", String(n));
    return `/lancamentos?${q}`;
  };

  const todayBalance = days.find((d) => d.phase === "hoje") ?? null;
  const overdueCount = history.filter((t) => isOverdue(t, today)).length;
  const isUncategorized = (t: Transaction) => t.kind !== "transferencia" && t.categoryId === null && t.invoiceCardId === null;
  const uncategorizedCount = monthItems.filter(isUncategorized).length;
  const semCategoria = first(sp.semcat) === "1";
  const deficit = low && low.endBalanceCents < 0 ? low : null;
  const advancedOpen =
    filters.kind !== null || filters.status !== null || filters.categoryId !== null || filters.minCents !== null ||
    filters.maxCents !== null || filters.from !== null || filters.to !== null || !filters.includePlanned;
  const accountLink = (id: number | null) => build({ accountId: id });
  const overdueLink = filters.status === "atrasado" ? build({ status: null }) : build({ status: "atrasado", month: null });
  const kindLink = (k: "entrada" | "saida") => build({ kind: filters.kind === k ? null : k });
  const semCatLink = build({}, { semcat: !semCategoria });
  // Categorias mais usadas no mês, como atalho de filtro.
  const catCount = new Map<number, number>();
  for (const t of monthItems) if (t.categoryId !== null) catCount.set(t.categoryId, (catCount.get(t.categoryId) ?? 0) + 1);
  const topCategories = [...catCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([id]) => categories.find((c) => c.id === id))
    .filter((c) => c !== undefined);

  // Semanas do design: 1–7, 8–14, 15–21 e 22 em diante. Dias vazios somem (menos hoje).
  const visibleGroups = groups
    .filter((g) => !onlyFuture || g.date >= today)
    .map((g) => ({
      ...g,
      items: g.items.filter((t) => (!hideTransfers || t.kind !== "transferencia") && (!semCategoria || isUncategorized(t))),
    }))
    .filter((g) => g.items.length > 0 || g.date === today);
  const weeks: { n: number; start: number; end: number; days: typeof visibleGroups }[] = [];
  for (const g of visibleGroups) {
    const n = Math.min(Math.ceil(Number(g.date.slice(8)) / 7), 4);
    let w = weeks.find((x) => x.n === n);
    if (!w) {
      w = { n, start: (n - 1) * 7 + 1, end: n === 4 ? Number(to.slice(8)) : n * 7, days: [] };
      weeks.push(w);
    }
    w.days.push(g);
  }
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const [ty, tm, td] = today.split("-").map(Number);
  const todayDate = new Date(ty, tm - 1, td);
  const todayShort = `${td} de ${todayDate.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")}`;
  const todayLong = cap(todayDate.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }));
  const monthName = cap(monthLabel(month));
  const pad = (n: number) => String(n).padStart(2, "0");
  const dot = ["bg-primary", "bg-secondary", "bg-tertiary-container", "bg-surface-bright", "bg-primary-fixed"];
  const chipBase = "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 font-label-md text-label-md transition-colors max-sm:min-h-11";
  const chipOff = `${chipBase} bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface`;
  const chipOn = `${chipBase} bg-surface-container-high font-semibold text-primary`;
  const scopeCls = (on: boolean) =>
    `flex min-h-9 items-center rounded-lg px-3.5 py-1.5 font-label-md text-label-md transition-colors max-sm:min-h-11 ${on ? "bg-primary-container font-semibold text-on-primary" : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"}`;
  const iconCls = "material-symbols-outlined";

  return (
    <PageShell>
      <PageHeader
        title="Lançamentos"
        subtitle={searching ? "Resultado da busca" : undefined}
        actions={
          <>
            {!searching && <MonthStepper label={monthName} prevHref={link(shiftMonth(month, -1))} nextHref={link(shiftMonth(month, 1))} />}
            <FormLink href="/lancamentos/novo" className={`${PRIMARY_ACTION} max-sm:hidden`}>
              <span aria-hidden className={`${iconCls} text-body-lg font-bold`}>add</span>
              <span>Novo lançamento</span>
            </FormLink>
          </>
        }
      >
        {!searching && (
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={todayInMonth ? "#hoje" : build({ month: null })}
              className="flex min-h-9 items-center gap-1.5 rounded-lg bg-surface-container-low px-3.5 py-1.5 font-label-md text-label-md text-primary transition-colors hover:bg-surface-container-high max-sm:min-h-11"
            >
              <span aria-hidden className="h-2 w-2 rounded-full bg-primary" />
              <span>Hoje ({todayShort})</span>
            </Link>
            <div className="flex items-center rounded-xl bg-surface-container-low p-1" role="group" aria-label="Escopo da lista">
              <Link href={build({}, { futuros: false })} aria-current={!onlyFuture ? "true" : undefined} className={scopeCls(!onlyFuture)}>
                Todos
              </Link>
              <Link href={build({}, { futuros: true })} aria-current={onlyFuture ? "true" : undefined} className={scopeCls(onlyFuture)}>
                De hoje em diante
              </Link>
            </div>
          </div>
        )}
      </PageHeader>

      {showBalance && (
        <section className="flex flex-col gap-3" aria-label="Resumo do mês">
          {(overdueCount > 0 || deficit) && (
            <div className="flex flex-col gap-2">
              {overdueCount > 0 && (
                <Link href={overdueLink} className="flex items-center gap-2.5 rounded-lg bg-error-container/30 px-3.5 py-3 font-body-sm text-body-sm text-error transition-colors hover:bg-error-container/45">
                  <span aria-hidden className={`${iconCls} text-body-lg`}>pending_actions</span>
                  <span>
                    <strong className="font-semibold">
                      {overdueCount} {overdueCount === 1 ? "lançamento em atraso" : "lançamentos em atraso"}.
                    </strong>{" "}
                    Ver e confirmar
                  </span>
                </Link>
              )}
              {deficit && (
                <p role="status" className="flex items-center gap-2.5 rounded-lg bg-error-container/30 px-3.5 py-3 font-body-sm text-body-sm text-error">
                  <span aria-hidden className={`${iconCls} text-body-lg`}>warning</span>
                  <span>
                    <strong className="font-semibold">Saldo fica negativo em {formatDateBR(deficit.date).slice(0, 5)}.</strong>
                  </span>
                </p>
              )}
            </div>
          )}

          <div className="rounded-xl bg-surface-container p-5 lg:p-6">
            <dl className={`grid grid-cols-1 gap-3 ${todayBalance ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
              {todayBalance && (
                <Stat label="Saldo hoje">
                  <Amount cents={todayBalance.endBalanceCents} className={todayBalance.endBalanceCents < 0 ? "text-error" : "text-on-surface"} />
                </Stat>
              )}
              <Stat
                label={todayInMonth || futureMonth ? "Previsto no fim do mês" : "Saldo no fim do mês"}
                note={endOfMonth ? formatDateBR(endOfMonth.date).slice(0, 5) : undefined}
              >
                <Amount cents={endOfMonth?.endBalanceCents ?? 0} className={(endOfMonth?.endBalanceCents ?? 0) < 0 ? "text-error" : "text-on-surface"} />
              </Stat>
              <Stat
                label={projected.length ? "Menor saldo previsto" : "Menor saldo do mês"}
                note={low ? (lowIsOpening ? "abertura do mês" : formatDayHeader(low.date)) : undefined}
              >
                <Amount cents={low?.endBalanceCents ?? 0} className={deficit ? "text-error" : "text-on-surface"} />
              </Stat>
            </dl>
            <div className="mt-5 border-t border-surface-container-highest/60 pt-4">
              <BalanceChart points={days.map((d) => ({ date: d.date, value: d.endBalanceCents, phase: d.phase }))} />
            </div>
          </div>
        </section>
      )}

      {searching && searchTotals ? (
        <section className="overflow-hidden rounded-xl bg-surface-container" aria-label="Totais da busca">
          <dl className="grid grid-cols-1 divide-y divide-surface-container-highest/60 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <FlowCell label="Receitas">
              <Amount cents={searchTotals.incomeCents} className="text-primary" />
            </FlowCell>
            <FlowCell label="Despesas">
              <Amount cents={searchTotals.expenseCents} className="text-tertiary" />
            </FlowCell>
            <FlowCell label="Líquido">
              <Amount cents={searchTotals.netCents} className="text-on-surface" />
            </FlowCell>
          </dl>
        </section>
      ) : (
        <section className="overflow-hidden rounded-xl bg-surface-container" aria-label="Fluxo do mês">
          <div className="grid grid-cols-1 divide-y divide-surface-container-highest/60 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <FlowLink
              href={kindLink("entrada")}
              active={filters.kind === "entrada"}
              label="Entradas"
              filterLabel="Filtrar só entradas"
              sign="+"
              tone="text-primary"
              done={entradas.done}
              planned={entradas.planned}
              none="Nenhuma entrada prevista"
            />
            <FlowLink
              href={kindLink("saida")}
              active={filters.kind === "saida"}
              label="Saídas"
              filterLabel="Filtrar só saídas"
              sign="−"
              tone="text-tertiary"
              done={saidas.done}
              planned={saidas.planned}
              none="Nenhuma saída prevista"
            >
              {cardPurchasesCents > 0 && (
                <p className="mt-0.5 font-label-sm text-label-sm text-on-surface-variant">
                  <Amount cents={cardPurchasesCents} /> em compras no cartão, que saem na fatura
                </p>
              )}
            </FlowLink>
            <div className="p-4">
              <p className="font-label-md text-label-md text-on-surface-variant">{futureMonth ? "Resultado previsto" : "Resultado do mês"}</p>
              <p className={`mt-1 font-headline-md text-headline-md ${resultCents < 0 ? "text-tertiary" : "text-on-surface"}`}>
                {resultCents > 0 && "+"}
                <Amount cents={resultCents} />
              </p>
              <p className="mt-0.5 font-label-sm text-label-sm text-on-surface-variant">
                {futureMonth ? (
                  <>Previsão para {monthName.split(" ")[0].toLowerCase()}</>
                ) : (
                  <>Já realizado: {resultado.done > 0 && "+"}<Amount cents={resultado.done} /></>
                )}
              </p>
              {outsideCents !== 0 && (
                <p className="mt-0.5 font-label-sm text-label-sm text-on-surface-variant">
                  Guardado/transferido: {outsideCents > 0 && "+"}<Amount cents={outsideCents} />, fora do resultado
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Busca e chips de filtro */}
      <form className="flex flex-col gap-3 rounded-xl bg-surface-container-low p-4" method="get" role="search">
        {filters.month && <input type="hidden" name="mes" value={filters.month} />}
        {onlyFuture && <input type="hidden" name="futuros" value="1" />}
        {hideTransfers && <input type="hidden" name="semtransf" value="1" />}
        {semCategoria && <input type="hidden" name="semcat" value="1" />}
        <div className="relative w-full">
          <span aria-hidden className={`${iconCls} pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body-lg text-on-surface-variant`}>search</span>
          <input
            type="search"
            name="q"
            defaultValue={filters.text}
            placeholder="Buscar por descrição…"
            aria-label="Buscar na descrição"
            className="w-full rounded-lg bg-surface-container py-3 pl-11 pr-11 font-body-md text-body-md text-on-surface outline-none placeholder:text-on-surface-variant focus:ring-2 focus:ring-primary [&::-webkit-search-cancel-button]:hidden"
          />
          {filters.text && (
            <Link href={build({ text: "" })} aria-label="Limpar busca" className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-body-md text-on-surface-variant hover:text-on-surface">
              <span aria-hidden className={iconCls}>close</span>
            </Link>
          )}
          <button className="sr-only">Filtrar</button>
        </div>

        <input type="checkbox" id="mais-filtros" aria-controls="filtros-avancados" defaultChecked={advancedOpen} className="peer sr-only" />
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 font-label-md text-label-md text-on-surface-variant">Conta</span>
            <Link href={accountLink(null)} className={accountId === undefined ? chipOn : chipOff}>
              Todas
            </Link>
            {allAccounts
              .filter((a) => !a.archived && isSpendable(a))
              .map((a, i) => (
                <Link key={a.id} href={accountLink(a.id)} className={accountId === a.id ? chipOn : chipOff}>
                  <span className={`h-2 w-2 rounded-full ${dot[i % dot.length]}`} />
                  {a.name}
                </Link>
              ))}
            <div className="mx-1 h-5 w-px bg-surface-container-highest" />
            <Link href={overdueLink} className={`${chipBase} ${filters.status === "atrasado" ? "bg-surface-container-high" : "bg-surface-container"} ${overdueCount > 0 ? "text-error hover:bg-error-container/20" : "text-on-surface-variant hover:bg-surface-container-high"}`}>
              <span aria-hidden className={`${iconCls} text-[14px]`}>pending_actions</span>
              Em atraso ({overdueCount})
            </Link>
            <Link href={semCatLink} className={`${chipBase} ${semCategoria ? "bg-surface-container-high" : "bg-surface-container"} text-tertiary hover:bg-surface-container-high`}>
              <span aria-hidden className={`${iconCls} text-[14px]`}>label_off</span>
              Sem categoria ({uncategorizedCount})
            </Link>
            <Link href={build({}, { semtransf: !hideTransfers })} aria-current={hideTransfers ? "true" : undefined} className={hideTransfers ? chipOn : chipOff}>
              <span aria-hidden className={`${iconCls} text-[14px]`}>swap_horiz</span>
              {hideTransfers ? "Transferências ocultas" : "Ocultar transferências"}
            </Link>
          </div>
          <div className="flex items-center gap-3">
            {filtered && (
              <Link href="/lancamentos" className="font-label-md text-label-md text-primary hover:underline">
                Limpar filtros
              </Link>
            )}
            <label htmlFor="mais-filtros" className="flex min-h-9 cursor-pointer items-center gap-1 rounded-lg bg-surface-container px-3 py-1.5 font-label-md text-label-md text-on-surface-variant transition-colors hover:bg-surface-container-high max-sm:min-h-11 peer-focus-visible:ring-2 peer-focus-visible:ring-primary">
              <span aria-hidden className={`${iconCls} text-body-md`}>tune</span>
              <span>Mais filtros</span>
            </label>
          </div>
        </div>

        {topCategories.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 font-label-md text-label-md text-on-surface-variant">Categoria</span>
            {topCategories.map((c) => (
              <Link key={c.id} href={build({ categoryId: filters.categoryId === c.id ? null : c.id })} className={filters.categoryId === c.id ? chipOn : chipOff}>
                {c.name}
              </Link>
            ))}
          </div>
        )}

        <div id="filtros-avancados" className="hidden flex-wrap items-center gap-4 border-t border-surface-container-highest/40 pt-3 peer-checked:flex">
          <div className="grid w-full grid-cols-2 gap-3 md:grid-cols-4">
            <select name="tipo" defaultValue={filters.kind ?? ""} className="input" aria-label="Filtrar por tipo">
              <option value="">Todos os tipos</option>
              <option value="receita">Receita</option>
              <option value="despesa">Despesa</option>
              <option value="transferencia">Transferência</option>
              <option value="entrada">Entrada de caixa</option>
              <option value="saida">Saída de caixa</option>
            </select>
            <select name="situacao" defaultValue={filters.status ?? ""} className="input" aria-label="Filtrar por situação">
              <option value="">Todas as situações</option>
              <option value="previsto">Previsto</option>
              <option value="efetivado">Efetivado</option>
              <option value="atrasado">Em atraso</option>
            </select>
            <select name="conta" defaultValue={accountId ?? ""} className="input" aria-label="Filtrar por conta">
              <option value="">Todas as contas</option>
              <AccountOptions accounts={allAccounts} />
            </select>
            <select name="categoria" defaultValue={filters.categoryId ?? ""} className="input" aria-label="Filtrar por categoria">
              <option value="">Todas as categorias</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parentId ? "— " : ""}
                  {c.name}
                </option>
              ))}
            </select>
            <MoneyInput name="min" defaultValue={filters.minCents !== null ? centsToInput(filters.minCents) : ""} placeholder="Valor mínimo" className="input" aria-label="Valor mínimo" />
            <MoneyInput name="max" defaultValue={filters.maxCents !== null ? centsToInput(filters.maxCents) : ""} placeholder="Valor máximo" className="input" aria-label="Valor máximo" />
            <label className="font-label-sm text-label-sm text-on-surface-variant">
              De
              <input type="date" name="de" defaultValue={filters.from ?? ""} className="input mt-1" aria-label="Data inicial" />
            </label>
            <label className="font-label-sm text-label-sm text-on-surface-variant">
              Até
              <input type="date" name="ate" defaultValue={filters.to ?? ""} className="input mt-1" aria-label="Data final" />
            </label>
            <select name="previstos" defaultValue={filters.includePlanned ? "1" : "0"} className="input col-span-2" aria-label="Previstos">
              <option value="1">Incluir previstos</option>
              <option value="0">Só o que já aconteceu</option>
            </select>
            <button className="min-h-11 rounded-lg bg-primary-container px-4 py-2 font-label-md text-label-md font-semibold text-on-primary transition hover:opacity-95">Aplicar filtros</button>
          </div>
        </div>
      </form>
      {filters.periodSwapped && (
        <p role="status" className="font-label-sm text-label-sm text-on-surface-variant">As datas estavam invertidas; troquei “De” e “Até”.</p>
      )}
      {!searching && !showBalance && filtered && (
        <p className="font-label-sm text-label-sm text-on-surface-variant">O saldo por dia some quando há filtro, porque a lista não mostra todo o fluxo.</p>
      )}
      {searching && !filters.to && filters.includePlanned && (
        <p className="font-label-sm text-label-sm text-on-surface-variant">
          Sem data final, a busca olha até {monthLabel(shiftMonth(today.slice(0, 7), 12))}. Informe “Até” para ir além.
        </p>
      )}

      {/* Lista */}
      {search ? (
        <div className="flex flex-col gap-4" aria-label="Lista de lançamentos">
          <p className="px-2 font-body-sm text-body-sm text-on-surface-variant">
            {listed.length} {listed.length === 1 ? "resultado" : "resultados"}
          </p>
          {listed.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl bg-surface-container-low py-8 text-center">
              <p className="font-body-sm text-body-sm text-on-surface-variant">Nenhum lançamento encontrado.</p>
              <Link href="/lancamentos" className="font-label-md text-label-md text-primary hover:underline">Limpar busca e filtros</Link>
            </div>
          ) : (
            searchGroups.map((g) => (
              <section key={g.date} className="flex flex-col gap-2" aria-label={formatDayHeader(g.date)}>
                <header className="flex items-center gap-2 px-2 py-1">
                  <h2 className="font-label-md text-label-md font-bold text-on-surface">{formatDayHeader(g.date)}</h2>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    {g.items.length} {g.items.length === 1 ? "lançamento" : "lançamentos"}
                  </span>
                </header>
                <ul className="flex flex-col gap-1.5 rounded-xl bg-surface-container-low p-2">
                  {g.items.map((t) => (
                    <FeedRow key={t.id} t={t} />
                  ))}
                </ul>
              </section>
            ))
          )}
          {search.pages > 1 && (
            <nav className="flex items-center justify-between font-body-sm text-body-sm" aria-label="Paginação">
              {search.page > 1 ? (
                <Link href={pageLink(search.page - 1)} className="rounded-lg bg-surface-container px-4 py-2 text-on-surface hover:bg-surface-container-high">
                  ‹ Anterior
                </Link>
              ) : (
                <span />
              )}
              <p className="text-on-surface-variant">
                Página {search.page} de {search.pages}
              </p>
              {search.page < search.pages ? (
                <Link href={pageLink(search.page + 1)} className="rounded-lg bg-surface-container px-4 py-2 text-on-surface hover:bg-surface-container-high">
                  Próxima ›
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </div>
      ) : weeks.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-surface-container-low py-8 text-center">
          <p className="font-body-sm text-body-sm text-on-surface-variant">{filtered ? "Nenhum lançamento com esses filtros." : "Nenhum lançamento neste mês."}</p>
          {filtered ? (
            <Link href="/lancamentos" className="font-label-md text-label-md text-primary hover:underline">Limpar filtros</Link>
          ) : (
            <FormLink href="/lancamentos/novo" className="font-label-md text-label-md text-primary hover:underline">Adicionar lançamento</FormLink>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-6" aria-label="Lista de lançamentos">
          {weeks.map((w) => {
            const items = w.days.flatMap((d) => d.items);
            // Com saldo, o subtotal é a variação dele na semana, então sempre bate com o "Saldo ao fim".
            // Sem saldo (filtro ativo), soma o que a lista mostra: fatura entra, compra no cartão não.
            const endBalance = showBalance ? balanceOf.get(`${month}-${pad(w.end)}`) : undefined;
            // "De hoje em diante" corta a semana de hoje no próprio dia de hoje, não no primeiro dia com lançamento.
            const weekStart = `${month}-${pad(w.start)}`;
            const startDate = onlyFuture && todayInMonth && today > weekStart ? today : weekStart;
            const before = balanceOf.get(addDays(startDate, -1))?.endBalanceCents ?? openingCents;
            const subtotal = endBalance ? endBalance.endBalanceCents - before : items.reduce((sum, t) => sum + listedFlowCents(t, cash.cardIds), 0);
            return (
              <section key={w.n} className="flex flex-col gap-2" aria-label={`Semana ${w.n}`}>
                <header className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 text-on-surface-variant">
                  <div className="flex items-center gap-2">
                    <h2 className="font-label-md text-label-md font-bold text-on-surface">
                      Semana {w.n} · {pad(w.start)} a {pad(w.end)} de {monthName.split(" ")[0].toLowerCase()}
                    </h2>
                    <span className="font-label-sm text-label-sm">
                      {items.length} {items.length === 1 ? "lançamento" : "lançamentos"}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 font-label-md text-label-md">
                    <span>
                      Subtotal: <strong className={`font-semibold ${subtotal < 0 ? "text-tertiary" : "text-primary"}`}>{subtotal > 0 && "+"}<Amount cents={subtotal} /></strong>
                    </span>
                    {endBalance && (
                      <span>
                        Saldo ao fim: <strong className={`font-semibold ${endBalance.endBalanceCents < 0 ? "text-error" : "text-on-surface"}`}><Amount cents={endBalance.endBalanceCents} /></strong>
                      </span>
                    )}
                  </div>
                </header>
                <div className="flex flex-col gap-1.5 rounded-xl bg-surface-container-low p-2">
                  {w.days.map((g) => {
                    if (g.date !== today) {
                      const bal = balanceOf.get(g.date);
                      return (
                        <div key={g.date}>
                          <ul className="flex flex-col gap-1.5">
                            {g.items.map((t) => (
                              <FeedRow key={t.id} t={t} />
                            ))}
                          </ul>
                          {/* O saldo só aparece quando o dia o mudou. */}
                          {bal && bal.endBalanceCents !== prevBalance.get(g.date) && (
                            <p className="px-3 pt-1 text-right font-label-sm text-label-sm text-on-surface-variant">
                              Saldo ao fim do dia <Amount cents={bal.endBalanceCents} className={`font-semibold ${bal.endBalanceCents < 0 ? "text-error" : "text-on-surface-variant"}`} />
                            </p>
                          )}
                        </div>
                      );
                    }
                    return (
                      <div key={g.date} id="hoje" className="flex scroll-mt-28 flex-col gap-1.5" aria-label={formatDayHeader(g.date)}>
                        <div className="my-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-y border-primary/40 px-3 py-3">
                          <div>
                            <p className="flex items-center gap-2 font-headline-md text-body-md font-bold text-on-surface">
                              <span aria-hidden className="h-2 w-2 rounded-full bg-primary" />
                              Hoje · {todayLong}
                            </p>
                            <p className="font-label-sm text-label-sm text-on-surface-variant">Acima: o que já aconteceu. Abaixo: o que está previsto.</p>
                          </div>
                        </div>
                        {g.items.length === 0 ? (
                          <p className="px-3 py-2 font-body-sm text-body-sm text-on-surface-variant">Nenhum lançamento hoje.</p>
                        ) : (
                          <ul className="flex flex-col gap-1.5">
                            {g.items.map((t) => (
                              <FeedRow key={t.id} t={t} />
                            ))}
                          </ul>
                        )}
                        {showBalance && (
                          <p className="my-3 flex items-center gap-3 font-label-sm text-label-sm text-on-surface-variant" role="separator">
                            <span className="h-px flex-1 bg-surface-container-highest" />
                            Projeção
                            <span className="h-px flex-1 bg-surface-container-highest" />
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {!searching && todayInMonth && <ScrollToToday targetId="hoje" />}

      <FormLink
        href="/lancamentos/novo"
        aria-label="Novo lançamento"
        className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary-container text-on-primary shadow-lg shadow-black/40 transition-transform focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-container/40 active:scale-95 sm:hidden"
      >
        <span aria-hidden className={`${iconCls} text-3xl font-bold`}>add</span>
      </FormLink>
    </PageShell>
  );
}
