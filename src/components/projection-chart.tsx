import { useId } from "react";
import { formatDateBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import type { DayBalance } from "@/lib/projection";

const shortDate = (iso: string) => formatDateBR(iso).slice(0, 5);
const brlShort = (cents: number) => `R$ ${Math.round(cents / 100).toLocaleString("pt-BR")}`;

/** Passo "redondo" (1, 2, 2,5, 5 × 10^n) para ter cerca de 3 faixas entre o menor e o maior valor. */
function niceStep(rangeCents: number) {
  const exp = 10 ** Math.floor(Math.log10(Math.max(rangeCents, 100) / 3));
  return [1, 2, 2.5, 5, 10].map((f) => f * exp).find((s) => s * 3 >= rangeCents) ?? 10 * exp;
}

/**
 * Saldo projetado dia a dia. Eixo de valores à esquerda, datas embaixo, e hoje, menor saldo e fim
 * rotulados em cima dos pontos (formas diferentes, não só cor). A linha é SVG esticado; marcas e textos são HTML, sem distorção.
 */
export function ProjectionChart({ days }: { days: DayBalance[] }) {
  const id = useId();
  if (days.length < 2) return null;

  const values = days.map((d) => d.endBalanceCents);
  const last = days.length - 1;
  const lowest = Math.min(...values);
  const lowI = values.indexOf(lowest);
  const negative = lowest < 0;

  const step = niceStep(Math.max(...values, 0) - Math.min(...values, 0));
  const bottom = Math.floor(Math.min(...values, 0) / step) * step;
  const top = Math.ceil(Math.max(...values, 0) / step) * step || step;
  const ticks: number[] = [];
  for (let v = bottom; v <= top; v += step) ticks.push(v);

  const px = (i: number) => (i / last) * 100;
  const py = (v: number) => (1 - (v - bottom) / (top - bottom)) * 100;
  const points = values.map((v, i) => `${px(i).toFixed(2)},${py(v).toFixed(2)}`).join(" ");
  const zeroY = py(0);
  const dateTicks = [0, 1, 2, 3].map((n) => Math.round((n * last) / 3));

  const summary = `Saldo projetado de ${shortDate(days[0].date)} a ${shortDate(days[last].date)}: começa em ${formatBRL(values[0])}, menor saldo de ${formatBRL(lowest)} em ${shortDate(days[lowI].date)}, termina em ${formatBRL(values[last])}.`;

  /** Rótulo ao lado de um ponto; nas pontas ele se ancora para dentro, para não sair do gráfico. */
  const label = (i: number, title: string, cents: number, where: "above" | "below", tone?: string) => {
    const edge = i / last < 0.12 ? "start" : i / last > 0.88 ? "end" : "mid";
    return (
      <span
        key={`${i}-${title}`}
        aria-hidden
        className={`absolute whitespace-nowrap font-body-sm text-body-sm leading-tight text-on-surface-variant ${edge === "start" ? "text-left" : edge === "end" ? "text-right" : "text-center"}`}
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

  const merged = lowI === 0 ? "start" : lowI === last ? "end" : null;

  return (
    <figure className="m-0">
      <figcaption className="mb-3 font-label-md text-label-md text-on-surface-variant">Seu saldo dia a dia nos próximos {last} dias</figcaption>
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
              {ticks.map((v) => (
                <line key={v} x1="0" x2="100" y1={py(v)} y2={py(v)} stroke={v === 0 ? "var(--color-outline)" : "var(--color-outline-variant)"} strokeWidth="1" strokeDasharray={v === 0 ? undefined : "3 4"} vectorEffect="non-scaling-stroke" opacity={v === 0 ? 0.9 : 0.6} />
              ))}
              <polyline points={points} fill="none" stroke="var(--color-primary)" strokeWidth="3" strokeLinejoin="round" clipPath={`url(#${id}-above)`} vectorEffect="non-scaling-stroke" />
              <polyline points={points} fill="none" stroke="var(--color-error)" strokeWidth="3" strokeLinejoin="round" clipPath={`url(#${id}-below)`} vectorEffect="non-scaling-stroke" />
            </svg>

            {/* Marcas: hoje (círculo cheio), menor saldo (losango), fim (círculo vazado) */}
            <span aria-hidden className="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-on-surface ring-2 ring-surface-container" style={{ left: `${px(0)}%`, top: `${py(values[0])}%` }} />
            <span aria-hidden className="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-on-surface bg-surface-container" style={{ left: `${px(last)}%`, top: `${py(values[last])}%` }} />
            {!merged && <span aria-hidden className={`absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 ring-2 ring-surface-container ${negative ? "bg-error" : "bg-primary"}`} style={{ left: `${px(lowI)}%`, top: `${py(lowest)}%` }} />}

            {label(0, merged === "start" ? `Hoje, ${shortDate(days[0].date)}, e menor saldo` : `Hoje, ${shortDate(days[0].date)}`, values[0], "above", merged === "start" && negative ? "text-error" : undefined)}
            {label(last, merged === "end" ? `${shortDate(days[last].date)}, menor saldo` : shortDate(days[last].date), values[last], "above", merged === "end" && negative ? "text-error" : undefined)}
            {!merged && label(lowI, `Menor saldo, ${shortDate(days[lowI].date)}`, lowest, "below", negative ? "text-error" : undefined)}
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
    </figure>
  );
}
