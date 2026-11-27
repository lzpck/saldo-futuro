import { shiftMonth, monthBounds, monthLabel, todayISO } from "@/lib/dates";
import type { Db } from "@/lib/db/connection";
import { formatBRL } from "@/lib/money";
import { ESTIMATED_FROM_MONTH, monthlyOutlook } from "@/lib/month-outlook";
import { addDays } from "@/lib/projection";
import { isCard, isSpendable, listAccounts } from "@/lib/repos/accounts";
import { loadSchedule } from "@/lib/repos/schedule";

const MONTHS = 6;
const monthName = (ym: string) => monthLabel(ym).split(" de ")[0];

/** Próximos 6 meses: entrou, saiu, sobra e saldo final de cada um. Saldo final vem logo depois do mês, que é o que se procura numa rolagem lateral. */
export function OutlookTable({ db }: { db: Db }) {
  const today = todayISO();
  const everything = listAccounts(db);
  const accounts = everything.filter(isSpendable);
  const cards = everything.filter(isCard);
  const { transactions } = loadSchedule(db, monthBounds(shiftMonth(today.slice(0, 7), MONTHS - 1)).to, today, addDays(today, 400));
  const rows = monthlyOutlook({
    accounts: accounts.map((a) => ({ id: a.id, initialBalanceCents: a.initialBalanceCents })),
    transactions,
    today,
    months: MONTHS,
    scope: new Set(accounts.map((a) => a.id)),
    cardIds: new Set(cards.map((c) => c.id)),
  });
  const neg = (cents: number) => (cents < 0 ? "text-error" : "");
  const th = "py-2 pl-4 font-semibold first:pl-0";

  return (
    <section className="rounded-xl bg-surface-container p-5 shadow-md lg:p-6" aria-labelledby="proximos-meses">
      <h2 id="proximos-meses" className="font-headline-md text-headline-md">Próximos 6 meses</h2>
      <p className="mt-1 font-body-sm text-body-sm text-on-surface-variant">
        Entrou e Saiu são o caixa do mês, com o previsto. Sobra é o que entrou menos o que saiu, e % é a sobra sobre o que entrou. Do {ESTIMATED_FROM_MONTH + 1}º mês em diante os valores são estimados.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[34rem] font-body-md text-body-md">
          <caption className="sr-only">Entrou, saiu, sobra e saldo final dos próximos 6 meses</caption>
          <thead>
            <tr className="text-right font-label-md text-label-md text-on-surface-variant">
              <th scope="col" className={`${th} text-left`}>Mês</th>
              <th scope="col" className={th}>Saldo final</th>
              <th scope="col" className={th}>Sobra</th>
              <th scope="col" className={th}>% do que entrou</th>
              <th scope="col" className={th}>Entrou</th>
              <th scope="col" className={th}>Saiu</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.month} className={`border-t border-outline-variant/20 text-right ${i === 0 ? "font-semibold" : ""}`}>
                <th scope="row" className="py-2.5 text-left font-medium">
                  {monthName(r.month)}
                  {r.estimated && <span className="ml-2 font-label-md text-label-md font-normal text-on-surface-variant">estimado</span>}
                </th>
                <td className={`py-2.5 pl-4 font-semibold ${neg(r.endBalanceCents)}`}>{formatBRL(r.endBalanceCents)}</td>
                <td className={`py-2.5 pl-4 ${neg(r.sobraCents)}`}>{formatBRL(r.sobraCents)}</td>
                <td className={`py-2.5 pl-4 ${neg(r.sobraCents)}`}>{r.percent === null ? "—" : `${r.percent}%`}</td>
                <td className="py-2.5 pl-4">{formatBRL(r.entrouCents)}</td>
                <td className="py-2.5 pl-4">{formatBRL(r.saiuCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
