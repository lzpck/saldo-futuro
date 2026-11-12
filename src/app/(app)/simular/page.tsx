import Link from "next/link";
import { PageHeader, PageShell, PANEL, PRIMARY_ACTION } from "@/components/page-shell";
import { todayISO } from "@/lib/dates";
import { getDb } from "@/lib/db/connection";
import { decodeScenario, scenarioHref } from "@/lib/scenario";
import { evaluateScenario, invoiceRows, resolveChoices } from "@/lib/simulation";
import { PlanGrid } from "./plan-grid";

const icon = "material-symbols-outlined";

function Notice({ title, children, href, action }: { title: string; children?: React.ReactNode; href: string; action: string }) {
  return (
    <div className={`${PANEL} space-y-3`} role="alert">
      <h2 className="font-headline-md text-headline-md">{title}</h2>
      {children && <p className="text-body-md text-on-surface-variant">{children}</p>}
      <Link href={href} className="btn btn-primary">{action}</Link>
    </div>
  );
}

export default async function SimulatePage({ searchParams }: { searchParams: Promise<{ c?: string | string[] }> }) {
  const { c } = await searchParams;
  const today = todayISO();
  const header = <PageHeader title="Simular compras" subtitle="Compare jeitos de pagar a mesma coisa nos próximos 6 meses, sem gravar nada." />;
  const decoded = decodeScenario(typeof c === "string" ? c : undefined, today);

  if (!decoded.ok) {
    return (
      <PageShell>
        {header}
        <Notice title="Este link de cenário está inválido" href="/simular" action="Começar de novo" />
      </PageShell>
    );
  }
  const { scenario } = decoded;

  if (scenario.items.length === 0) {
    return (
      <PageShell>
        {header}
        <div className={`${PANEL} mx-auto w-full max-w-xl space-y-4 text-center`}>
          <p className="text-body-lg">Adicione o que você pensa em comprar para ver como isso muda seu saldo nos próximos 6 meses.</p>
          <Link href={scenarioHref(scenario, "/simular/item")} className={`${PRIMARY_ACTION} mx-auto w-fit`}>
            <span aria-hidden className={`${icon} text-body-lg font-bold`}>add</span>
            <span>Item</span>
          </Link>
        </div>
      </PageShell>
    );
  }

  let data;
  try {
    const db = getDb();
    const choices = resolveChoices(db, scenario, today);
    data = {
      choices,
      base: evaluateScenario(db, scenario, null, choices.ctx),
      evaluations: scenario.plans.map((_, p) => evaluateScenario(db, scenario, p, choices.ctx)),
    };
  } catch (e) {
    return (
      <PageShell>
        {header}
        <Notice title="Não foi possível simular" href={scenarioHref(scenario)} action="Tentar de novo">
          {e instanceof Error ? e.message : undefined}
        </Notice>
      </PageShell>
    );
  }

  const { choices, base, evaluations } = data;
  const cardName = choices.cards.find((c) => c.id === choices.ctx.cardId)?.name ?? null;
  return (
    <PageShell>
      {header}
      <PlanGrid
        scenario={scenario}
        base={base}
        evaluations={evaluations}
        invoices={invoiceRows(base, evaluations)}
        cardName={cardName}
        accounts={choices.accounts.map((a) => ({ id: a.id, name: a.name }))}
        cards={choices.cards.map((card) => ({ id: card.id, name: card.name }))}
        ctx={{ accountId: choices.ctx.accountId, cardId: choices.ctx.cardId }}
        today={today}
      />
    </PageShell>
  );
}
