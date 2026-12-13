"use client";

import { useEffect, useId, useRef, useState } from "react";
import { formatDateBR } from "@/lib/dates";
import { formatBRL } from "@/lib/money";
import { chartGeometry, linePath, type ChartPoint } from "./chart-math";

/** Altura do desenho: mais baixa no celular, para a lista chegar mais cedo à primeira tela. */
const H_WIDE = 176;
const H_NARROW = 132;
const PAD = { top: 34, right: 16, bottom: 34, left: 58 };
/** Largura antes da primeira medição (servidor): o desenho nunca é distorcido, só reescalado por igual. */
const W0 = 720;
const FONT = 11;

const PHASE_LABEL = { real: "Saldo real", hoje: "Hoje", futuro: "Projeção" } as const;
const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const short = (iso: string) => `${iso.slice(8)} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const dm = (iso: string) => formatDateBR(iso).slice(0, 5);
/** Valor curto para o eixo: "R$ 5k", "-R$ 1,5k". */
const axis = (cents: number) => {
  const r = Math.abs(cents) / 100;
  const body = r >= 1000 ? `${(r / 1000).toFixed(1).replace(".", ",").replace(",0", "")}k` : String(Math.round(r));
  return `${cents < 0 ? "-" : ""}R$ ${body}`;
};

type Box = { left: number; w: number; y: number; h: number };
const hit = (a: Box, b: Box, gap = 4) => a.left < b.left + b.w + gap && b.left < a.left + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Etiqueta ancorada num ponto: abaixo dele, ou acima se faltar espaço; sempre dentro da área do gráfico. */
function place(W: number, x: number, y: number, text: string, side: "below" | "above"): Box {
  const w = text.length * (FONT * 0.6) + 16;
  const left = Math.min(Math.max(x - w / 2, PAD.left), W - PAD.right - w);
  return { left, w, h: 18, y: side === "below" ? y + 12 : y - 30 };
}

function Tag({ box, text, bg, ink }: { box: Box; text: string; bg: string; ink: string }) {
  return (
    <g>
      <rect x={box.left} y={box.y} width={box.w} height={box.h} rx={4} className={bg} />
      <text x={box.left + box.w / 2} y={box.y + 12.5} fontSize={FONT} fontWeight={700} textAnchor="middle" className={ink}>
        {text}
      </text>
    </g>
  );
}

/**
 * Saldo de fim de dia ao longo do mês: verde acima do zero, coral abaixo, sólido até hoje e tracejado na projeção.
 * O desenho usa a largura real do contêiner (1 unidade = 1 px), então o texto nunca é esticado.
 */
export function BalanceChart({ points }: { points: ChartPoint[] }) {
  const uid = useId().replace(/:/g, "");
  const ref = useRef<HTMLElement>(null);
  const [W, setW] = useState(W0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.max(280, Math.round(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (points.length === 0) return null;

  const H = W < 520 ? H_NARROW : H_WIDE;
  const g = chartGeometry(points, W, H, PAD);
  const values = points.map((p) => p.value);
  const todayIdx = points.findIndex((p) => p.phase === "hoje");
  const lowIdx = values.indexOf(Math.min(...values));
  const highIdx = values.indexOf(Math.max(...values));
  let jumpIdx = -1;
  for (let i = 1; i < values.length; i++) {
    if (jumpIdx === -1 || Math.abs(values[i] - values[i - 1]) > Math.abs(values[jumpIdx] - values[jumpIdx - 1])) jumpIdx = i;
  }
  const flat = values.every((v) => v === values[0]);
  const active = hover ?? todayIdx;
  const activePoint = active >= 0 ? points[active] : null;
  const baseY = g.zeroY ?? (g.min > 0 ? H - PAD.bottom : PAD.top);
  const bottomY = H - PAD.bottom;
  const last = points[points.length - 1];
  const summary =
    `Saldo de fim de dia no mês. ${todayIdx >= 0 ? `Hoje: ${formatBRL(values[todayIdx])}. ` : ""}` +
    `Menor saldo: ${formatBRL(values[lowIdx])} em ${dm(points[lowIdx].date)}. Último dia, ${dm(last.date)}: ${formatBRL(last.value)}.`;

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    for (let i = 1; i < g.x.length; i++) if (Math.abs(g.x[i] - px) < Math.abs(g.x[best] - px)) best = i;
    setHover(best);
  }

  const solid = linePath(g.x, g.y, 0, g.solidEnd);
  const dashed = linePath(g.x, g.y, g.dashedStart, points.length - 1);
  const full = linePath(g.x, g.y, 0, points.length - 1);
  const area = `${full} L${g.x[points.length - 1].toFixed(1)},${baseY.toFixed(1)} L${g.x[0].toFixed(1)},${baseY.toFixed(1)} Z`;

  // Linhas de grade: maior saldo, zero (quando o saldo o cruza) e menor saldo.
  const gridValues = [...new Set([values[highIdx], values[lowIdx], ...(g.zeroY !== null ? [0] : [])])];
  const yOf = (v: number) => (v === 0 ? (g.zeroY ?? baseY) : g.y[values.indexOf(v)]);

  // Etiquetas no gráfico: Hoje e Menor sempre; o maior salto só se couber sem cobrir as outras.
  const todayText = `Hoje: ${formatBRL(values[todayIdx] ?? 0)}`;
  const lowText = `${dm(points[lowIdx].date)} · Menor: ${formatBRL(values[lowIdx])}`;
  const sideFor = (y: number) => (y + 12 + 18 > bottomY + 4 ? "above" : "below");
  // A etiqueta do menor saldo só diz algo quando ele não é o ponto de partida; vermelha, só se for negativo.
  const lowNeg = values[lowIdx] < 0;
  const showLow = !flat && lowIdx !== todayIdx && (lowIdx !== 0 || lowNeg);
  const todayBox = todayIdx >= 0 ? place(W, g.x[todayIdx], g.y[todayIdx], todayText, sideFor(g.y[todayIdx])) : null;
  let lowBox = showLow ? place(W, g.x[lowIdx], g.y[lowIdx], lowText, sideFor(g.y[lowIdx])) : null;
  if (lowBox && todayBox && hit(lowBox, todayBox)) {
    const flipped = place(W, g.x[lowIdx], g.y[lowIdx], lowText, lowBox.y > g.y[lowIdx] ? "above" : "below");
    if (!hit(flipped, todayBox)) lowBox = flipped;
  }
  const jumpDelta = jumpIdx > 0 ? values[jumpIdx] - values[jumpIdx - 1] : 0;
  const jumpText = `${jumpIdx > 0 ? dm(points[jumpIdx].date) : ""} · ${jumpDelta > 0 ? "+" : ""}${formatBRL(jumpDelta)}`;
  let jumpBox: Box | null = null;
  if (!flat && jumpIdx > 0 && jumpIdx !== lowIdx && jumpIdx !== todayIdx) {
    const b = place(W, g.x[jumpIdx], g.y[jumpIdx], jumpText, "above");
    // Não cobre as outras etiquetas, nem a bolinha de hoje, nem a linha vertical de hoje.
    const dot = (i: number): Box => ({ left: g.x[i] - 8, w: 16, y: g.y[i] - 8, h: 16 });
    const crossesToday = todayIdx >= 0 && g.x[todayIdx] > b.left - 4 && g.x[todayIdx] < b.left + b.w + 4;
    if (![todayBox, lowBox, ...(todayIdx >= 0 ? [dot(todayIdx)] : [])].some((o) => o && hit(b, o)) && !crossesToday) jumpBox = b;
  }

  // Datas do eixo, na posição do ponto que nomeiam. Entram por prioridade e só se não se encostarem.
  type XLabel = { idx: number; text: string; left: number; w: number; kind: "hoje" | "menor" | "salto" | "plain" };
  const candidates: { idx: number; kind: XLabel["kind"] }[] = [
    { idx: todayIdx, kind: "hoje" },
    { idx: !flat && lowIdx !== todayIdx ? lowIdx : -1, kind: "menor" },
    { idx: 0, kind: "plain" },
    { idx: points.length - 1, kind: "plain" },
    { idx: jumpBox ? jumpIdx : -1, kind: "salto" },
  ];
  const xLabels: XLabel[] = [];
  for (const c of candidates) {
    if (c.idx < 0 || xLabels.some((l) => l.idx === c.idx)) continue;
    const text = c.kind === "hoje" ? `${short(points[c.idx].date)} (Hoje)` : short(points[c.idx].date);
    const w = text.length * (FONT * 0.58) + 16;
    const left = Math.min(Math.max(g.x[c.idx] - w / 2, 0), W - w);
    const b: Box = { left, w, y: 0, h: 1 };
    if (xLabels.some((l) => hit(b, { left: l.left, w: l.w, y: 0, h: 1 }, 6))) continue;
    xLabels.push({ idx: c.idx, text, left, w, kind: c.kind });
  }

  const line = (clip: string, color: string) => (
    <g clipPath={`url(#${uid}${clip})`}>
      {dashed && <path d={dashed} fill="none" className={color} strokeWidth={3} strokeDasharray="6 6" strokeLinejoin="round" strokeLinecap="round" opacity={0.9} />}
      {solid && <path d={solid} fill="none" className={color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />}
    </g>
  );

  return (
    <figure ref={ref} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height={H}
        className="block touch-pan-y overflow-visible tabular-nums"
        role="img"
        aria-label={summary}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={`${uid}s`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" className="text-primary" stopColor="currentColor" stopOpacity="0.32" />
            <stop offset="100%" className="text-primary" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${uid}d`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" className="text-error" stopColor="currentColor" stopOpacity="0" />
            <stop offset="100%" className="text-tertiary-container" stopColor="currentColor" stopOpacity="0.35" />
          </linearGradient>
          <clipPath id={`${uid}a`}>
            <rect x={0} y={0} width={W} height={baseY} />
          </clipPath>
          <clipPath id={`${uid}b`}>
            <rect x={0} y={baseY} width={W} height={H - baseY + 20} />
          </clipPath>
        </defs>

        {gridValues.map((v) => (
          <g key={v}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={yOf(v)}
              y2={yOf(v)}
              className={v === 0 ? "stroke-outline" : "stroke-surface-container-highest"}
              strokeWidth={v === 0 ? 1.5 : 1}
              strokeDasharray={v === 0 ? undefined : "4 4"}
              opacity={v === 0 ? 0.65 : 1}
            />
            <text x={PAD.left - 8} y={yOf(v) + 4} fontSize={FONT} fontWeight={v === 0 ? 700 : 500} textAnchor="end" className={v < 0 ? "fill-error" : v === 0 ? "fill-on-surface" : "fill-on-surface-variant"}>
              {v === 0 ? "R$ 0" : axis(v)}
            </text>
          </g>
        ))}

        {todayIdx >= 0 && (
          <line x1={g.x[todayIdx]} x2={g.x[todayIdx]} y1={PAD.top - 12} y2={bottomY + 6} className="stroke-primary" strokeWidth={1.5} strokeDasharray="3 3" />
        )}

        <path d={area} fill={`url(#${uid}s)`} clipPath={`url(#${uid}a)`} />
        <path d={area} fill={`url(#${uid}d)`} clipPath={`url(#${uid}b)`} />
        {line("a", "stroke-primary")}
        {line("b", "stroke-tertiary-container")}

        {jumpBox && (
          <g>
            <circle cx={g.x[jumpIdx]} cy={g.y[jumpIdx]} r={5} className="fill-primary-fixed stroke-surface-dim" strokeWidth={2} />
            <Tag box={jumpBox} text={jumpText} bg="fill-surface-container" ink={jumpDelta > 0 ? "fill-income" : "fill-on-surface"} />
          </g>
        )}
        {todayBox && (
          <g>
            <circle cx={g.x[todayIdx]} cy={g.y[todayIdx]} r={6} className="fill-primary stroke-surface-dim" strokeWidth={2.5} />
            <Tag box={todayBox} text={todayText} bg="fill-on-primary-container" ink="fill-primary" />
          </g>
        )}
        {lowBox && (
          <g>
            <circle cx={g.x[lowIdx]} cy={g.y[lowIdx]} r={6} className={`${lowNeg ? "fill-error" : "fill-on-surface-variant"} stroke-surface-dim`} strokeWidth={2.5} />
            <Tag box={lowBox} text={lowText} bg={lowNeg ? "fill-error-container" : "fill-surface-container-high"} ink={lowNeg ? "fill-on-error-container" : "fill-on-surface"} />
          </g>
        )}

        {active >= 0 && hover !== null && (
          <g>
            <line x1={g.x[active]} x2={g.x[active]} y1={PAD.top - 12} y2={bottomY + 6} className="stroke-outline" strokeWidth={1} opacity={0.5} />
            <circle cx={g.x[active]} cy={g.y[active]} r={5} className="fill-on-surface stroke-surface-dim" strokeWidth={2} />
          </g>
        )}

        {xLabels.map((l) => {
          const isLowNeg = l.kind === "menor" && values[l.idx] < 0;
          const ink = l.kind === "hoje" ? "fill-on-surface" : isLowNeg ? "fill-error" : l.kind === "salto" ? "fill-income" : "fill-on-surface-variant";
          const bg = l.kind === "hoje" ? "fill-surface-container-high" : isLowNeg ? "fill-error-container/40" : null;
          return (
            <g key={l.idx}>
              {bg && <rect x={l.left} y={H - 22} width={l.w} height={20} rx={4} className={bg} />}
              <text x={l.left + l.w / 2} y={H - 8} fontSize={FONT} fontWeight={bg || l.kind === "salto" ? 700 : 500} textAnchor="middle" className={ink}>
                {l.text}
              </text>
            </g>
          );
        })}
      </svg>

      {/* O valor de hoje já está na etiqueta; este quadro só aparece quando o dedo ou o mouse escolhe outro dia. */}
      {hover !== null && activePoint && (
        <figcaption className="pointer-events-none absolute -top-3 right-0 flex items-baseline gap-3 rounded-lg bg-surface-container-high px-3 py-1.5 font-body-sm text-body-sm">
          <span className="text-on-surface-variant">
            {formatDateBR(activePoint.date)} · {PHASE_LABEL[activePoint.phase]}
          </span>
          <span className={`font-semibold ${activePoint.value < 0 ? "text-error" : "text-on-surface"}`}>{formatBRL(activePoint.value)}</span>
        </figcaption>
      )}
    </figure>
  );
}
