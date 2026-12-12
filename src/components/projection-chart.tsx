import { useId } from "react";
import { formatDateBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import type { DayBalance } from "@/lib/projection";

const shortDate = (iso: string) => formatDateBR(iso).slice(0, 5);
const brlShort = (cents: number) => `R$ ${Math.round(cents / 100).toLocaleString("pt-BR")}`;
const signed = (cents: number) => `${cents < 0 ? "-" : "+"}${formatBRL(Math.abs(cents))}`;
/** Dias em que o saldo mudou o bastante para merecer uma legenda; menos que isso é ruído. */
const MAX_EVENTS = 3;
const EVENT_MIN_SHARE = 0.15;

/** Passo "redondo" (1, 2, 2,5, 5 × 10^n) para ter cerca de 3 faixas entre o menor e o maior valor. */
function niceStep(rangeCents: number) {
  const exp = 10 ** Math.floor(Math.log10(Math.max(rangeCents, 100) / 3));
  return [1, 2, 2.5, 5, 10].map((f) => f * exp).find((s) => s * 3 >= rangeCents) ?? 10 * exp;
}

/**
 * Saldo dia a dia: linha cheia no que já aconteceu, tracejada no previsto (a partir de hoje). Eixo de valores
 * à esquerda, datas embaixo; hoje, menor saldo e fim rotulados ao lado dos pontos, longe do traço (formas
 * diferentes, não só cor). Os dias em que o saldo mais muda ganham uma legenda com o que aconteceu.
 * A linha é SVG esticado; marcas e textos são HTML, sem distorção.
 */
export function ProjectionChart({ days, eventNames = {} }: { days: DayBalance[]; eventNames?: Record<string, string> }) {
  const id = useId();
  if (days.length < 2) return null;

  const values = days.map((d) => d.endBalanceCents);
  const last = days.length - 1;
  const todayI = Math.max(0, days.findIndex((d) => d.phase === "hoje"));
  // Menor saldo só do que ainda vem: o passado já aconteceu e não é alerta.
  const ahead = values.slice(todayI);
  const lowest = Math.min(...ahead);
  const lowI = todayI + ahead.indexOf(lowest);
  const negative = lowest < 0;

  const step = niceStep(Math.max(...values, 0) - Math.min(...values, 0));
  const bottom = Math.floor(Math.min(...values, 0) / step) * step;
  const top = Math.ceil(Math.max(...values, 0) / step) * step || step;
  const ticks: number[] = [];
  for (let v = bottom; v <= top; v += step) ticks.push(v);

  const px = (i: number) => (i / last) * 100;
  const py = (v: number) => (1 - (v - bottom) / (top - bottom)) * 100;
  const line = (from: number, to: number) => values.slice(from, to + 1).map((v, k) => `${px(from + k).toFixed(2)},${py(v).toFixed(2)}`).join(" ");
  const zeroY = py(0);
  const dateTicks = [0, 1, 2, 3].map((n) => Math.round((n * last) / 3));

  // Maiores variações do que ainda vem. Entram na legenda; só ganham marca na linha os que não caem em hoje, menor saldo ou fim.
  const range = Math.max(Math.max(...values) - Math.min(...values), 100);
  const events = days
    .flatMap((d, i) => (i > todayI ? [{ i, date: d.date, delta: values[i] - values[i - 1] }] : []))
    .filter((e) => Math.abs(e.delta) >= range * EVENT_MIN_SHARE)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, MAX_EVENTS)
    .sort((a, b) => a.i - b.i);

  const summary = `Saldo de ${shortDate(days[0].date)} a ${shortDate(days[last].date)}, previsto a partir de hoje (${shortDate(days[todayI].date)}): hoje ${formatBRL(values[todayI])}, menor saldo previsto de ${formatBRL(lowest)} em ${shortDate(days[lowI].date)}, termina em ${formatBRL(values[last])}.${events.length ? ` Maiores mudanças: ${events.map((e) => `${shortDate(e.date)} ${signed(e.delta)}${eventNames[e.date] ? `, ${eventNames[e.date]}` : ""}`).join("; ")}.` : ""}`;

  /** Lado do rótulo: o oposto de onde a linha vem e vai, para o traço nunca passar por cima do texto. */
  const sideFor = (i: number): "above" | "below" => {
    const near = [values[i - 1], values[i + 1]].filter((v): v is number => v !== undefined);
    return near.reduce((s, v) => s + v, 0) / near.length > values[i] ? "below" : "above";
  };

  /** Rótulo ao lado de um ponto; nas pontas ele se ancora para dentro, para não sair do gráfico. */
  const label = (i: number, title: string, cents: number, tone?: string) => {
    // "Hoje" estende o texto para a direita: à esquerda fica o trecho real, que muitas vezes cai ali perto.
    // O menor saldo perto do fim estende o texto para a esquerda, para não bater no rótulo da data final.
    const edge = i === todayI || i / last < 0.12 ? "start" : i / last > 0.88 || (i === lowI && (last - i) / last < 0.55) ? "end" : "mid";
    const where = sideFor(i);
    return (
      <span
        key={`${i}-${title}`}
        aria-hidden
        className={`absolute whitespace-nowrap rounded bg-surface-container/90 px-1 font-body-sm text-body-sm leading-tight text-on-surface-variant ${edge === "start" ? "text-left" : edge === "end" ? "text-right" : "text-center"}`}
        style={{
          left: `${px(i)}%`,
          top: `${py(cents)}%`,
          transform: `translate(${edge === "start" ? "-4px" : edge === "end" ? "calc(-100% + 4px)" : "-50%"}, ${where === "above" ? "calc(-100% - 12px)" : "12px"})`,
        }}
      >
        {title}
        <span className={`block font-semibold ${tone ?? "text-on-surface"}`}>{formatBRL(cents)}</span>
      </span>
    );
  };

  const merged = lowI === todayI ? "today" : lowI === last ? "end" : null;
  const redTone = (when: boolean) => (when && negative ? "text-error" : undefined);
  /** Mesmo traço nas duas cores: azul-petróleo acima de zero, vermelho abaixo. */
  const stroke = (points: string, dashed: boolean) =>
    (["above", "below"] as const).map((side) => (
      <polyline
        key={side}
        points={points}
        fill="none"
        className={side === "above" ? "stroke-primary-container" : "stroke-error"}
        strokeWidth="3"
        strokeLinejoin="round"
        strokeDasharray={dashed ? "7 6" : undefined}
        clipPath={`url(#${id}-${side === "above" ? "above" : "below"})`}
        vectorEffect="non-scaling-stroke"
      />
    ));

  return (
    <figure className="m-0">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <span className="text-body-md font-bold text-on-surface">Saldo previsto dia a dia nos próximos {last - todayI} dias</span>
        <span aria-hidden className="flex items-center gap-4 text-label-md font-medium text-on-surface-variant">
          {todayI > 0 && (
            <span className="flex items-center gap-1.5">
              <svg width="22" height="6" aria-hidden><line x1="0" x2="22" y1="3" y2="3" className="stroke-primary-container" strokeWidth="3" /></svg>
              Já aconteceu
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden><line x1="0" x2="22" y1="3" y2="3" className="stroke-primary-container" strokeWidth="3" strokeDasharray="5 4" /></svg>
            Previsto
          </span>
        </span>
      </figcaption>
      <div className="flex gap-3" role="img" aria-label={summary}>
        <div aria-hidden className="relative w-16 shrink-0">
          {ticks.map((v) => (
            <span key={v} className="absolute right-0 -translate-y-1/2 whitespace-nowrap font-label-md text-label-md text-on-surface-variant" style={{ top: `calc(40px + (100% - 80px) * ${py(v) / 100})` }}>
              {brlShort(v)}
            </span>
          ))}
        </div>
        <div className="relative h-56 min-w-0 flex-1 md:h-64">
          <div className="absolute inset-x-0 inset-y-10">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 h-full w-full overflow-visible">
              <defs>
                <clipPath id={`${id}-above`}><rect x="-1" y="-1" width="102" height={zeroY + 1} /></clipPath>
                <clipPath id={`${id}-below`}><rect x="-1" y={zeroY} width="102" height={101 - zeroY} /></clipPath>
              </defs>
              {/* Faixa abaixo de zero: o saldo negativo fica numa zona própria. */}
              {bottom < 0 && <rect x="0" y={zeroY} width="100" height={100 - zeroY} className="fill-error-container" opacity="0.7" />}
              {ticks.map((v) => (
                <line key={v} x1="0" x2="100" y1={py(v)} y2={py(v)} className={v === 0 ? "stroke-outline" : "stroke-outline-variant"} strokeWidth="1" strokeDasharray={v === 0 ? undefined : "3 4"} vectorEffect="non-scaling-stroke" opacity={v === 0 ? 0.9 : 0.6} />
              ))}
              {/* Hoje: divisa entre o que aconteceu e o que é previsto. */}
              {todayI > 0 && <line x1={px(todayI)} x2={px(todayI)} y1="0" y2="100" className="stroke-outline" strokeWidth="1" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" opacity="0.7" />}
              {todayI > 0 && stroke(line(0, todayI), false)}
              {stroke(line(todayI, last), true)}
            </svg>

            {/* Marcas: hoje (círculo cheio), menor saldo (losango), fim (círculo vazado), mudança grande (quadrado) */}
            {events.filter((e) => e.i !== lowI && e.i !== last).map((e) => (
              <span key={e.date} aria-hidden className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-[2px] bg-surface-container ring-2 ring-primary-container" style={{ left: `${px(e.i)}%`, top: `${py(values[e.i])}%` }} />
            ))}
            <span aria-hidden className="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary-container ring-2 ring-surface-container" style={{ left: `${px(todayI)}%`, top: `${py(values[todayI])}%` }} />
            <span aria-hidden className="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary-container bg-surface-container" style={{ left: `${px(last)}%`, top: `${py(values[last])}%` }} />
            {!merged && <span aria-hidden className={`absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 ring-2 ring-surface-container ${negative ? "bg-error" : "bg-primary-container"}`} style={{ left: `${px(lowI)}%`, top: `${py(lowest)}%` }} />}

            {label(todayI, merged === "today" ? `Hoje, ${shortDate(days[todayI].date)}, e menor saldo` : `Hoje, ${shortDate(days[todayI].date)}`, values[todayI], redTone(merged === "today"))}
            {label(last, merged === "end" ? `${shortDate(days[last].date)}, menor saldo` : shortDate(days[last].date), values[last], redTone(merged === "end"))}
            {!merged && label(lowI, `Menor saldo, ${shortDate(days[lowI].date)}`, lowest, redTone(true))}
          </div>
        </div>
      </div>
      <div aria-hidden className="relative ml-[4.75rem] mt-1 h-5 font-label-md text-label-md text-on-surface-variant">
        {dateTicks.map((i, n) => (
          <span key={i} className="absolute whitespace-nowrap" style={{ left: `${px(i)}%`, transform: n === 0 ? "none" : n === 3 ? "translateX(-100%)" : "translateX(-50%)" }}>
            {shortDate(days[i].date)}
          </span>
        ))}
      </div>
      {events.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-body-sm text-on-surface-variant">
          {events.map((e) => (
            <li key={e.date} className="flex items-start gap-1.5">
              <span aria-hidden className="mt-[7px] h-2 w-2 shrink-0 rounded-[2px] ring-2 ring-primary-container" />
              <span>
                {shortDate(e.date)} ·{" "}
                <span className={`font-semibold ${e.delta > 0 ? "text-income" : "text-on-surface"}`}>{signed(e.delta)}</span>
                {eventNames[e.date] ? <> · {eventNames[e.date]}</> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
