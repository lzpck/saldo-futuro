import Link from "next/link";
import { Amount } from "@/components/amount";
import { FormLink } from "@/components/form-link";
import { BalanceChart } from "@/components/balance-chart";
import { ScrollToToday } from "@/components/scroll-to-today";
import { ScrollToTop } from "@/components/scroll-to-top";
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
import { CEDULA_BG } from "@/lib/account-colors";
import { formatBRL } from "@/lib/money";
import { monthFlow } from "@/lib/month-flow";
import { dailyBalances, effectiveDate, groupByDay, isOverdue, lowestBalance, type DayBalance } from "@/lib/projection";
import { isCard, isSpendable, listAccounts } from "@/lib/repos/accounts";
import { listCategories } from "@/lib/repos/categories";
import { listSchedule } from "@/lib/repos/schedule";
import type { Transaction } from "@/lib/repos/transactions";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Estado "selecionado" único da tela: filete petróleo, fundo petróleo claro e texto petróleo. */
const SELECTED = "border-primary bg-primary/10 text-primary";

/** Entradas ou Saídas do mês: uma linha que leva ao filtro por tipo, e clicar de novo limpa. Zero fica apagado e sem sinal. */
function FlowLink({
  href, active, label, filterLabel, sign, tone, done, planned, none, children,
}: {
  href: string; active: boolean; label: string; filterLabel: string; sign: string; tone: string;
  done: number; planned: number; none: string; children?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-label={active ? `Mostrar todos os tipos (agora: ${label.toLowerCase()})` : filterLabel}
      title={active ? "Tirar o filtro" : filterLabel}
      className={`flex flex-col gap-0.5 border px-3 py-3 sm:px-4 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${active ? SELECTED : "border-transparent hover:bg-surface-container-high"}`}
    >
      <span className="flex items-center justify-between gap-2 font-label-md text-label-md text-on-surface-variant">
        {label}
        <span aria-hidden className="material-symbols-outlined text-[16px]">{active ? "filter_alt_off" : "filter_alt"}</span>
      </span>
      <span className={`flex flex-wrap items-baseline gap-x-2 ${done === 0 ? "text-on-surface-variant" : tone}`}>
        <span className={`font-headline-md text-headline-md ${done === 0 ? "font-normal" : ""}`}>
          {done === 0 ? "" : sign}<Amount cents={done} />
        </span>
        <span className="font-label-sm text-label-sm font-medium text-on-surface-variant">
          {planned > 0 ? <>+ <Amount cents={planned} /> previstas</> : none}
        </span>
      </span>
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

/** Filtro aplicado, com o x que o remove: o estado da lista fica sempre à vista. */
function Token({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-label={`Remover filtro: ${label}`}
      className="flex items-center gap-1 whitespace-nowrap rounded-full border border-outline-variant bg-surface-container py-1 pl-3 pr-2 font-label-md text-label-md text-on-surface transition-colors hover:bg-surface-container-high max-sm:min-h-11"
    >
      {children}
      <span aria-hidden className="material-symbols-outlined text-[16px] text-on-surface-variant">close</span>
    </Link>
  );
}

/** Cabeçalho de um dia: data à esquerda, saldo de fim de dia (quando a lista é o fluxo todo) à direita. Fica preso ao rolar. */
function DayHeader({ title, note, balance, today }: { title: React.ReactNode; note?: string; balance?: number; today?: boolean }) {
  return (
    <header className={`sticky top-0 z-10 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 rounded-lg border px-3 py-2 ${today ? "border-primary/50" : "border-transparent"} bg-surface-container-high`}>
      <h2 className="flex flex-wrap items-baseline gap-x-2 font-headline-md text-body-lg font-extrabold text-on-surface">
        {today && <span aria-hidden className="h-2 w-2 self-center rounded-full bg-primary" />}
        {title}
        {note && <span className="font-label-sm text-label-sm font-medium text-on-surface-variant">{note}</span>}
      </h2>
      {balance !== undefined && (
        <p className="flex items-baseline gap-2 font-label-md text-label-md text-on-surface-variant">
          {balance < 0 && <span className="rounded-full bg-error-container/50 px-2 py-0.5 font-bold text-error">Negativo</span>}
          Saldo <Amount cents={balance} className={`font-body-md text-body-md font-bold ${balance < 0 ? "text-error" : "text-on-surface"}`} />
        </p>
      )}
    </header>
  );
}

/** "Qua, 02 de dez": o dia da semana em tinta secundária, a data em destaque. */
function DayTitle({ date, prefix }: { date: string; prefix?: string }) {
  const [wd, ...rest] = formatDayHeader(date).split(", ");
  return (
    <>
      {prefix && <span>{prefix}</span>}
      <span className="font-semibold text-on-surface-variant">{wd}</span>
      <span>{rest.join(", ")}</span>
    </>
  );
}

const KIND_LABEL = { entrada: "Só entradas", saida: "Só saídas", receita: "Só receitas", despesa: "Só despesas", transferencia: "Só transferências" } as const;
const STATUS_LABEL = { atrasado: "Em atraso", previsto: "Só previstos", efetivado: "Só efetivados" } as const;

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

  // O gráfico e os avisos mostram o saldo real da conta e não dependem dos filtros da lista.
  // Já o saldo de cada dia só aparece quando a lista é o fluxo todo; filtrada, ele não bateria com as linhas.
  const showBalance = !searching && !filters.categoryId && !filters.kind && !filters.status && !filters.text && filters.includePlanned;
  const days: DayBalance[] = searching
    ? []
    : dailyBalances({
        accounts: scope.map((a) => ({ id: a.id, initialBalanceCents: a.initialBalanceCents })),
        transactions: history,
        today,
        from,
        to,
      });
  const balanceOf = new Map(days.map((d) => [d.date, d]));

  const projected = days.filter((d) => d.phase !== "real");
  const low = lowestBalance(projected.length ? projected : days);

  // Todos os cards usam a régua de caixa e o escopo do saldo (ADR 0005): fecham entre si e com o saldo.
  const { entradas, saidas } = monthFlow({ transactions: listed, today, from, to, ...cash });
  // Só compra de cartão fora do escopo: filtrando pelo próprio cartão, ela já é Saída e não "sai na fatura".
  const cardPurchasesCents = listed
    .filter((t) => {
      const day = effectiveDate(t, today);
      return t.kind === "despesa" && cash.cardIds.has(t.accountId) && !cash.scope.has(t.accountId) && day >= from && day <= to;
    })
    .reduce((sum, t) => sum + t.amountCents, 0);

  const onlyFuture = first(sp.futuros) === "1";
  const build = (over: Partial<typeof filters> = {}, flags: { futuros?: boolean } = {}) => {
    const q = filtersToParams({ ...filters, ...over });
    if (flags.futuros ?? onlyFuture) q.set("futuros", "1");
    return `/lancamentos?${q}`;
  };
  const link = (m: string) => build({ month: m });
  const pageLink = (n: number) => {
    const q = filtersToParams(filters);
    q.set("pagina", String(n));
    return `/lancamentos?${q}`;
  };

  const overdueCount = history.filter((t) => isOverdue(t, today)).length;
  const deficit = low && low.endBalanceCents < 0 ? low : null;
  const accountLink = (id: number | null) => build({ accountId: id });
  const overdueActive = filters.status === "atrasado";
  const overdueLink = overdueActive ? build({ status: null }) : build({ status: "atrasado", month: null });
  const kindLink = (k: "entrada" | "saida") => build({ kind: filters.kind === k ? null : k });

  // Categorias do mês como atalho de filtro. Vêm da lista sem os filtros de categoria, tipo, situação e texto,
  // para dar para trocar de uma para outra; a categoria ativa aparece sempre, mesmo sem lançamentos no mês.
  const catCount = new Map<number, number>();
  const monthBase = filterTransactions(history, { ...filters, text: "", kind: null, status: null, categoryId: null, from: null, to: null, minCents: null, maxCents: null }, categories, today, cash);
  for (const t of monthBase) if (t.date >= from && t.date <= to && t.categoryId !== null) catCount.set(t.categoryId, (catCount.get(t.categoryId) ?? 0) + 1);
  const topIds = [...catCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id]) => id);
  if (filters.categoryId !== null && !topIds.includes(filters.categoryId)) topIds.push(filters.categoryId);
  const topCategories = topIds.map((id) => categories.find((c) => c.id === id)).filter((c) => c !== undefined);

  // Um grupo por dia de calendário. Dias vazios somem (menos hoje).
  const visibleGroups = groups.filter((g) => (!onlyFuture || g.date >= today) && (g.items.length > 0 || g.date === today));
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const [ty, tm, td] = today.split("-").map(Number);
  const todayDate = new Date(ty, tm - 1, td);
  const todayShort = `${td} de ${todayDate.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")}`;
  const todayLong = cap(todayDate.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }));
  const monthName = cap(monthLabel(month));
  const chipBase = "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 font-label-md text-label-md transition-colors max-sm:min-h-11";
  const chipOff = `${chipBase} border-transparent bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface`;
  const chipOn = `${chipBase} font-semibold ${SELECTED}`;
  // Link de texto com alvo de 44px no celular.
  const textLink = "font-label-md text-label-md text-primary hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center";
  const scopeCls = (on: boolean) =>
    `flex min-h-9 items-center rounded-lg border px-3.5 py-1.5 font-label-md text-label-md transition-colors max-sm:min-h-11 ${on ? `font-semibold ${SELECTED}` : "border-transparent text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"}`;
  const iconCls = "material-symbols-outlined";
  const listCls = "flex flex-col divide-y divide-outline-variant/60";

  // Filtros aplicados que os chips de conta e categoria não mostram. Cada um sai com um toque.
  const tokens: { key: string; label: string; href: string }[] = [];
  const activeAccount = allAccounts.find((a) => a.id === accountId);
  if (activeAccount) tokens.push({ key: "conta", label: `Conta ${activeAccount.name}`, href: build({ accountId: null }) });
  const activeCategory = categories.find((c) => c.id === filters.categoryId);
  if (activeCategory) tokens.push({ key: "cat", label: `Categoria ${activeCategory.name}`, href: build({ categoryId: null }) });
  if (filters.text) tokens.push({ key: "q", label: `Busca “${filters.text}”`, href: build({ text: "" }) });
  if (filters.allMonths) tokens.push({ key: "tudo", label: "Todos os meses", href: build({ allMonths: false }) });
  if (filters.kind) tokens.push({ key: "tipo", label: KIND_LABEL[filters.kind], href: build({ kind: null }) });
  if (filters.status) tokens.push({ key: "sit", label: STATUS_LABEL[filters.status], href: build({ status: null }) });
  if (!filters.includePlanned) tokens.push({ key: "prev", label: "Sem previstos", href: build({ includePlanned: true }) });
  if (filters.from) tokens.push({ key: "de", label: `De ${formatDateBR(filters.from)}`, href: build({ from: null }) });
  if (filters.to) tokens.push({ key: "ate", label: `Até ${formatDateBR(filters.to)}`, href: build({ to: null }) });
  if (filters.minCents !== null) tokens.push({ key: "min", label: `Mínimo ${formatBRL(filters.minCents)}`, href: build({ minCents: null }) });
  if (filters.maxCents !== null) tokens.push({ key: "max", label: `Máximo ${formatBRL(filters.maxCents)}`, href: build({ maxCents: null }) });
  // Os parâmetros ativos viajam no formulário da busca: buscar nunca solta um filtro.
  const carried = [...filtersToParams({ ...filters, text: "" }).entries(), ...(onlyFuture ? [["futuros", "1"] as [string, string]] : [])];

  const filterCount = (accountId !== undefined ? 1 : 0) + (filters.categoryId !== null ? 1 : 0);

  return (
    <PageShell>
      <PageHeader
        title="Lançamentos"
        subtitle={searching ? "Resultado da busca" : undefined}
        actions={
          <>
            {!searching && (
              <>
                <Link
                  href={todayInMonth ? "#hoje" : build({ month: null })}
                  className="flex min-h-9 items-center gap-1.5 rounded-lg bg-surface-container-low px-3.5 py-1.5 font-label-md text-label-md text-primary transition-colors hover:bg-surface-container-high max-sm:min-h-11"
                >
                  <span aria-hidden className="h-2 w-2 rounded-full bg-primary" />
                  <span>Hoje<span className="max-sm:hidden"> ({todayShort})</span></span>
                </Link>
                <div className="flex items-center rounded-xl bg-surface-container-low p-1" role="group" aria-label="Quais dias mostrar">
                  <Link href={build({}, { futuros: false })} aria-current={!onlyFuture ? "true" : undefined} className={scopeCls(!onlyFuture)}>
                    Mês inteiro
                  </Link>
                  <Link href={build({}, { futuros: true })} aria-current={onlyFuture ? "true" : undefined} className={scopeCls(onlyFuture)}>
                    De hoje em diante
                  </Link>
                </div>
                <MonthStepper label={monthName} prevHref={link(shiftMonth(month, -1))} nextHref={link(shiftMonth(month, 1))} />
              </>
            )}
            <FormLink href="/lancamentos/novo" className={`${PRIMARY_ACTION} max-sm:hidden`}>
              <span aria-hidden className={`${iconCls} text-body-lg font-bold`}>add</span>
              <span>Novo lançamento</span>
            </FormLink>
          </>
        }
      />

      {!searching && (
        <section className="flex flex-col gap-3" aria-label="Resumo do mês">
          {(overdueCount > 0 || deficit) && (
            <div className="flex flex-col gap-2">
              {overdueCount > 0 && (
                <Link href={overdueLink} className="flex items-center gap-2.5 rounded-lg bg-error-container/30 px-3.5 py-3 font-body-sm text-body-sm text-error transition-colors hover:bg-error-container/45 max-sm:min-h-11">
                  <span aria-hidden className={`${iconCls} text-body-lg`}>pending_actions</span>
                  <span>
                    <strong className="font-semibold">
                      {overdueCount} {overdueCount === 1 ? "lançamento em atraso" : "lançamentos em atraso"}.
                    </strong>{" "}
                    {overdueActive ? "Mostrar todos" : "Ver e confirmar"}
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

          {/* Veredito do mês num bloco só: Entradas e Saídas (que também filtram) em cima, o gráfico embaixo. */}
          <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container">
            <div className="grid grid-cols-2 divide-x divide-outline-variant/60 border-b border-outline-variant/60" aria-label="Fluxo do mês" role="group">
              <FlowLink
                href={kindLink("entrada")}
                active={filters.kind === "entrada"}
                label="Entradas"
                filterLabel="Ver só entradas"
                sign="+"
                tone="text-income"
                done={entradas.done}
                planned={entradas.planned}
                none="nenhuma prevista"
              />
              <FlowLink
                href={kindLink("saida")}
                active={filters.kind === "saida"}
                label="Saídas"
                filterLabel="Ver só saídas"
                sign="−"
                tone="text-on-surface"
                done={saidas.done}
                planned={saidas.planned}
                none="nenhuma prevista"
              >
                {cardPurchasesCents > 0 && (
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    <Amount cents={cardPurchasesCents} /> em compras no cartão, que saem na fatura
                  </span>
                )}
              </FlowLink>
            </div>
            <div className="p-4 lg:p-5">
              <BalanceChart points={days.map((d) => ({ date: d.date, value: d.endBalanceCents, phase: d.phase }))} />
            </div>
          </div>
        </section>
      )}

      {searching && searchTotals && (
        <section className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container" aria-label="Totais da busca">
          <dl className="grid grid-cols-1 divide-y divide-outline-variant/60 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <FlowCell label="Receitas">
              <Amount cents={searchTotals.incomeCents} className="text-income" />
            </FlowCell>
            <FlowCell label="Despesas">
              <Amount cents={searchTotals.expenseCents} className="text-on-surface" />
            </FlowCell>
            <FlowCell label="Líquido">
              <Amount cents={searchTotals.netCents} className={searchTotals.netCents < 0 ? "text-error" : "text-on-surface"} />
            </FlowCell>
          </dl>
        </section>
      )}

      {/* Busca; conta e categoria ficam recolhidas, e o que estiver aplicado aparece nas fichas logo abaixo. */}
      <form className="flex flex-col gap-3 rounded-xl bg-surface-container-low p-4" method="get" role="search">
        {carried.map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <span aria-hidden className={`${iconCls} pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body-lg text-on-surface-variant`}>search</span>
            <input
              type="search"
              name="q"
              defaultValue={filters.text}
              placeholder={filters.allMonths ? "Buscar em todos os meses…" : `Buscar em ${monthName.split(" ")[0].toLowerCase()}…`}
              aria-label="Buscar na descrição"
              className="w-full rounded-lg bg-surface-container py-3 pl-11 pr-11 font-body-md text-body-md text-on-surface outline-none placeholder:text-on-surface-variant focus:ring-2 focus:ring-primary [&::-webkit-search-cancel-button]:hidden"
            />
            {filters.text && (
              <Link href={build({ text: "" })} aria-label="Limpar busca" className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-body-md text-on-surface-variant hover:text-on-surface">
                <span aria-hidden className={iconCls}>close</span>
              </Link>
            )}
          </div>
          <button className="min-h-11 shrink-0 rounded-lg bg-primary-container px-4 font-label-md text-label-md font-bold text-on-primary transition-colors hover:bg-primary-container/85 active:translate-y-px">
            Buscar
          </button>
        </div>

        <details className="group">
          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 self-start font-label-md text-label-md text-on-surface-variant hover:text-on-surface max-sm:min-h-11 [&::-webkit-details-marker]:hidden">
            <span aria-hidden className={`${iconCls} text-[18px] transition-transform group-open:rotate-90`}>chevron_right</span>
            Conta e categoria{filterCount > 0 && <span className="rounded-full bg-primary/10 px-2 py-0.5 font-bold text-primary">{filterCount}</span>}
          </summary>
          <div className="mt-2 flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 font-label-md text-label-md text-on-surface-variant">Conta</span>
              <Link href={accountLink(null)} aria-current={accountId === undefined ? "true" : undefined} className={accountId === undefined ? chipOn : chipOff}>
                Todas
              </Link>
              {/* Todas as contas ativas, não só as do dia a dia: Benefício, Caixinha e cartão também se filtram (a lista padrão as deixa de fora do saldo). */}
              {[...allAccounts.filter((a) => !a.archived)]
                .sort((x, y) => Number(!isSpendable(x)) - Number(!isSpendable(y)))
                .map((a) => (
                  <Link key={a.id} href={accountLink(a.id)} aria-current={accountId === a.id ? "true" : undefined} className={accountId === a.id ? chipOn : chipOff}>
                    <span aria-hidden className={`h-2 w-2 rounded-full ${CEDULA_BG[a.kind]}`} />
                    {a.name}
                  </Link>
                ))}
            </div>

            {topCategories.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 font-label-md text-label-md text-on-surface-variant">Categoria</span>
                {topCategories.map((c) => (
                  <Link key={c.id} href={build({ categoryId: filters.categoryId === c.id ? null : c.id })} aria-current={filters.categoryId === c.id ? "true" : undefined} className={filters.categoryId === c.id ? chipOn : chipOff}>
                    {c.name}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </details>

        {filters.text && !filters.allMonths && (
          <Link href={build({ allMonths: true })} className={`${textLink} self-start`}>
            Buscar “{filters.text}” em todos os meses
          </Link>
        )}
      </form>

      {(tokens.length > 0 || filtered) && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtros aplicados">
          {tokens.map((t) => (
            <Token key={t.key} href={t.href} label={t.label}>
              {t.label}
            </Token>
          ))}
          {filtered && (
            <Link href="/lancamentos" className={`${textLink} px-1`}>
              Limpar filtros
            </Link>
          )}
        </div>
      )}
      {filters.periodSwapped && (
        <p role="status" className="font-label-sm text-label-sm text-on-surface-variant">As datas estavam invertidas; troquei “De” e “Até”.</p>
      )}
      {!searching && filtered && !showBalance && (
        <p className="font-label-sm text-label-sm text-on-surface-variant">O saldo de cada dia só aparece sem filtros, porque a lista não mostra todo o fluxo. O gráfico segue mostrando o saldo real.</p>
      )}
      {searching && !filters.to && filters.includePlanned && (
        <p className="font-label-sm text-label-sm text-on-surface-variant">
          Sem data final, a busca olha até {monthLabel(shiftMonth(today.slice(0, 7), 12))}. Informe “Até” para ir além.
        </p>
      )}

      {/* Lista */}
      {search ? (
        <div className="flex flex-col gap-6" role="group" aria-label="Lista de lançamentos">
          <p className="px-3 font-body-sm text-body-sm text-on-surface-variant">
            {listed.length} {listed.length === 1 ? "resultado" : "resultados"}
          </p>
          {listed.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl bg-surface-container-low py-8 text-center">
              <p className="font-body-sm text-body-sm text-on-surface-variant">Nenhum lançamento encontrado.</p>
              <Link href="/lancamentos" className={textLink}>Limpar busca e filtros</Link>
            </div>
          ) : (
            searchGroups.map((g) => (
              <section key={g.date} className="flex flex-col" aria-label={formatDayHeader(g.date)}>
                <DayHeader title={<DayTitle date={g.date} />} note={`${g.items.length} ${g.items.length === 1 ? "lançamento" : "lançamentos"}`} />
                <ul className={listCls}>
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
                <Link href={pageLink(search.page - 1)} className="flex items-center rounded-lg bg-surface-container px-4 py-2 text-on-surface hover:bg-surface-container-high max-sm:min-h-11">
                  ‹ Anterior
                </Link>
              ) : (
                <span />
              )}
              <p className="text-on-surface-variant">
                Página {search.page} de {search.pages}
              </p>
              {search.page < search.pages ? (
                <Link href={pageLink(search.page + 1)} className="flex items-center rounded-lg bg-surface-container px-4 py-2 text-on-surface hover:bg-surface-container-high max-sm:min-h-11">
                  Próxima ›
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </div>
      ) : visibleGroups.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-xl bg-surface-container-low py-8 text-center">
          <p className="font-body-sm text-body-sm text-on-surface-variant">{filtered ? "Nenhum lançamento com esses filtros neste mês." : "Nenhum lançamento neste mês."}</p>
          {filters.text && (
            <Link href={build({ allMonths: true })} className={textLink}>
              Buscar “{filters.text}” em todos os meses
            </Link>
          )}
          {filtered ? (
            <Link href="/lancamentos" className={textLink}>Mostrar tudo</Link>
          ) : (
            <FormLink href="/lancamentos/novo" className={textLink}>Adicionar lançamento</FormLink>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-6" role="group" aria-label="Lista de lançamentos">
          {visibleGroups.map((g) => {
            const isToday = g.date === today;
            const balance = showBalance ? balanceOf.get(g.date)?.endBalanceCents : undefined;
            return (
              <section key={g.date} id={isToday ? "hoje" : undefined} className="flex scroll-mt-4 flex-col" aria-label={isToday ? `Hoje, ${todayLong}` : formatDayHeader(g.date)}>
                <DayHeader today={isToday} title={<DayTitle date={g.date} prefix={isToday ? "Hoje ·" : undefined} />} balance={balance} />
                {g.items.length === 0 ? (
                  <p className="px-3 py-3 font-body-sm text-body-sm text-on-surface-variant">Nenhum lançamento hoje.</p>
                ) : (
                  <ul className={listCls}>
                    {g.items.map((t) => (
                      <FeedRow key={t.id} t={t} />
                    ))}
                  </ul>
                )}
                {isToday && showBalance && (
                  <p className="mt-4 flex items-center gap-3 font-label-sm text-label-sm text-on-surface-variant" role="separator">
                    <span className="h-px flex-1 bg-outline-variant" />
                    Projeção
                    <span className="h-px flex-1 bg-outline-variant" />
                  </p>
                )}
              </section>
            );
          })}
        </div>
      )}
      {/* Só recentraliza em hoje ao abrir o mês, não depois de cada filtro. */}
      {!searching && !filtered && todayInMonth && <ScrollToToday targetId="hoje" />}

      {/* Folga para os botões flutuantes não taparem a última linha (no celular, o AppMain já reserva). */}
      <div aria-hidden className="hidden h-24 md:block" />

      {/* Botões flutuantes: voltar ao topo (a página abre em hoje) acima de "Novo lançamento", em qualquer tela. */}
      <ScrollToTop className="fixed bottom-36 right-4 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-outline-variant bg-surface-container text-on-surface shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-container/40 active:scale-95 md:bottom-24 md:right-7" />

      <FormLink
        href="/lancamentos/novo"
        aria-label="Novo lançamento"
        className="fixed bottom-20 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-primary-container text-on-primary shadow-lg shadow-black/40 transition-transform hover:scale-105 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-container/40 active:scale-95 md:bottom-7 md:right-7 md:h-14 md:w-14"
      >
        <span aria-hidden className={`${iconCls} text-[28px] font-bold`}>add</span>
      </FormLink>
    </PageShell>
  );
}
