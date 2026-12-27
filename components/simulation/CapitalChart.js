'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as echarts from '@/lib/charts/echarts';
import { CARD_COLOR, OVERLAY_Z, SECOND_LINE_DASH } from '@/components/dashboard/progressionStyle';
import { formatUsd } from '@/lib/utils/formatters';
import { CARD, formatWeekRange } from './simulationText';

const LABEL_GAP = 10;
const LABEL_HEIGHT = 16;
/** Por debajo de este ancho no caben los rótulos del final de cada línea: queda la leyenda */
const NARROW = 560;
/** La cartera real va punteada y el índice a rayas: dos referencias que no se confunden entre sí */
const OWNER_DASH = [2, 4];

/** Participantes con algo que pintar, siempre en el mismo orden: el color es de cada uno, no de su puesto */
function chartSeries({ models, standings, benchmark, owner }) {
  const hasData = (standing) => Boolean(standing) && (standing.weeks > 0 || standing.live !== null);
  return [
    ...models.filter((model) => hasData(standings.find((item) => item.key === model.key))).map(({ key, name, color }) => ({ key, name, color, dash: null })),
    ...(hasData(benchmark) ? [{ key: benchmark.key, name: benchmark.name, color: benchmark.color, dash: SECOND_LINE_DASH }] : []),
    ...(hasData(owner) ? [{ key: owner.key, name: owner.name, color: owner.color, dash: OWNER_DASH }] : []),
  ];
}

/** Muestra de una línea en la leyenda y el tooltip: continua, a rayas o punteada */
function swatchStyle({ color, dash }) {
  if (!dash) return { background: color };
  const [stroke, gap] = dash;
  return { background: `repeating-linear-gradient(to right, ${color} 0 ${stroke}px, transparent ${stroke}px ${stroke + Math.min(gap, 3)}px)` };
}

const swatchCss = (series) => `width:16px;height:2px;flex:none;background:${swatchStyle(series).background}`;

/**
 * Curva de capital: lo que tendría cada participante semana a semana, todos desde el mismo capital
 * inicial. Los modelos van en línea continua; el S&P 500 y la cartera real, que son referencias,
 * discontinuas. La semana en curso se añade como un último tramo más tenue, porque es provisional.
 * @param {{ state: object }} props - el estado de /api/simulation
 */
export default function CapitalChart({ state }) {
  const chartRef = useRef(null);
  const chartInstance = useRef(null);
  const activeIndex = useRef(null); // punto que se lee con el teclado

  const { curve, rounds, rules } = state;
  const series = useMemo(() => chartSeries(state), [state]);
  const settledWeeks = curve.filter((point) => point.number > 0 && !point.provisional).length;
  const hasProvisional = curve[curve.length - 1].provisional;

  useEffect(() => {
    const container = chartRef.current;
    if (!container || series.length === 0) return undefined;

    const chart = echarts.init(container);
    chartInstance.current = chart;
    activeIndex.current = null;
    const fontFamily = getComputedStyle(container).fontFamily;
    const context = document.createElement('canvas').getContext('2d');
    context.font = `600 12px ${fontFamily}`;

    const lastIndex = curve.length - 1;
    const lastSettled = hasProvisional ? lastIndex - 1 : lastIndex;
    const labels = series.map((item) => ({ ...item, value: curve[lastIndex].capital[item.key], text: `${item.name} ${formatUsd(curve[lastIndex].capital[item.key], { decimals: 0 })}` }));
    const labelWidth = Math.ceil(Math.max(...labels.map(({ text }) => context.measureText(text).width))) + LABEL_GAP + 4;

    const weekTitle = (point) => {
      if (point.number === 0) return 'Inicio';
      const round = rounds.find((item) => item.weekStart === point.weekStart);
      const dates = round ? ` · ${formatWeekRange(round.firstSession, round.lastSession)}` : '';
      return `Semana ${point.number}${dates}${point.provisional ? ' · provisional' : ''}`;
    };

    const tooltipHtml = (index) => {
      const point = curve[index];
      const rows = [...series]
        .sort((a, b) => point.capital[b.key] - point.capital[a.key])
        .map(
          (item) =>
            `<div style="display:flex;align-items:center;gap:8px;margin-top:4px"><span style="${swatchCss(item)}"></span><span style="color:#a1a1aa">${item.name}</span><strong style="margin-left:auto;padding-left:16px">${formatUsd(point.capital[item.key])}</strong></div>`
        )
        .join('');
      return `<div style="font-size:12px;line-height:1.4;font-variant-numeric:tabular-nums"><div style="color:#a1a1aa">${weekTitle(point)}</div>${rows}</div>`;
    };

    const line = (item, from, to, extra) => ({
      name: item.name,
      type: 'line',
      data: curve.map((point, index) => (index >= from && index <= to ? point.capital[item.key] : null)),
      showSymbol: false,
      silent: true,
      lineStyle: { width: 2, join: 'round', cap: 'round', color: item.color, type: item.dash ?? 'solid', ...extra },
      itemStyle: { color: item.color, borderColor: CARD_COLOR, borderWidth: 2 },
      emphasis: { disabled: true },
      z: item.dash ? 3 : 4,
    });

    let drawnWidth = 0;
    const render = () => {
      const width = container.clientWidth;
      if (!width || width === drawnWidth) return;
      drawnWidth = width;
      chart.resize();

      const narrow = width < NARROW;
      const right = narrow ? 12 : labelWidth + 6;

      chart.setOption(
        {
          backgroundColor: 'transparent',
          textStyle: { fontFamily },
          animationDuration: 400,
          tooltip: {
            trigger: 'axis',
            confine: true,
            backgroundColor: 'rgba(9, 9, 11, 0.95)',
            borderColor: '#3f3f46',
            textStyle: { color: '#fafafa' },
            axisPointer: { type: 'line', snap: true, lineStyle: { color: '#52525b', type: 'solid', width: 1 } },
            formatter: (params) => (params[0] ? tooltipHtml(params[0].dataIndex) : ''),
          },
          grid: { left: 0, right, top: 16, bottom: 4, containLabel: true },
          xAxis: {
            type: 'category',
            boundaryGap: false,
            data: curve.map((point) => (point.number === 0 ? 'Inicio' : `S${point.number}`)),
            axisLine: { lineStyle: { color: '#474747' } },
            axisTick: { show: false },
            axisLabel: { color: '#a1a1aa', hideOverlap: true },
          },
          yAxis: {
            type: 'value',
            scale: true,
            splitNumber: 4,
            axisLabel: { color: '#a1a1aa', formatter: (value) => formatUsd(value, { decimals: 0 }) },
            splitLine: { lineStyle: { color: '#26262b' } },
          },
          series: [
            // Serie invisible con todos los puntos: la recorren el tooltip y las flechas
            { type: 'line', data: curve.map(() => rules.initialCapital), showSymbol: false, symbolSize: 0, silent: true, lineStyle: { opacity: 0 }, itemStyle: { opacity: 0 }, emphasis: { disabled: true } },
            ...series.map((item) => line(item, 0, lastSettled)),
            ...(hasProvisional ? series.map((item) => line(item, lastSettled, lastIndex, { opacity: 0.5 })) : []),
          ],
        },
        { notMerge: true }
      );

      // En píxeles: la línea del capital inicial, el final de cada curva y su rótulo
      const toPixel = (index, value) => chart.convertToPixel({ gridIndex: 0 }, [index, value]);
      const [startX, baseY] = toPixel(0, rules.initialCapital);
      const [endX] = toPixel(lastIndex, rules.initialCapital);
      const placed = labels.map((label) => ({ ...label, y: toPixel(lastIndex, label.value)[1] })).sort((a, b) => a.y - b.y);
      // Los rótulos que se pisan se separan hacia abajo; si se salen, se sube el grupo entero
      placed.forEach((label, index) => {
        label.textY = index === 0 ? label.y : Math.max(label.y, placed[index - 1].textY + LABEL_HEIGHT);
      });
      const overflow = Math.max(0, (placed[placed.length - 1]?.textY ?? 0) - (container.clientHeight - 34));
      placed.forEach((label) => {
        label.textY -= overflow;
      });

      chart.setOption({
        graphic: [
          {
            type: 'group',
            silent: true,
            children: [
              { type: 'line', shape: { x1: startX, y1: baseY, x2: endX, y2: baseY }, style: { stroke: '#52525b', lineWidth: 1 }, z: 1 },
              ...placed.flatMap(({ text, color, y, textY }) => [
                { type: 'circle', shape: { cx: endX, cy: y, r: 4 }, style: { fill: color, stroke: CARD_COLOR, lineWidth: 2 }, z: OVERLAY_Z },
                ...(narrow
                  ? []
                  : [
                      {
                        type: 'text',
                        x: endX + LABEL_GAP,
                        y: textY,
                        style: { text, fill: '#d4d4d8', stroke: CARD_COLOR, lineWidth: 4, font: `600 12px ${fontFamily}`, textVerticalAlign: 'middle' },
                        z: OVERLAY_Z,
                      },
                    ]),
              ]),
            ].map((element) => ({ silent: true, ...element })),
          },
        ],
      });
    };

    render();
    const resizeObserver = new ResizeObserver(render);
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      chartInstance.current = null;
      chart.dispose();
    };
  }, [curve, rounds, rules, series, hasProvisional]);

  // Con el gráfico enfocado, las flechas recorren las semanas; se empieza por la última
  const handleKeyDown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const last = curve.length - 1;
    const step = event.key === 'ArrowLeft' ? -1 : 1;
    activeIndex.current = Math.max(0, Math.min(last, (activeIndex.current ?? last) + step));
    chartInstance.current?.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: activeIndex.current });
  };
  const hideReading = () => {
    chartInstance.current?.dispatchAction({ type: 'hideTip' });
    chartInstance.current?.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
  };

  if (series.length === 0) return null;

  return (
    <section aria-label="Curva de capital" className={`${CARD} p-4`}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold text-zinc-100">Curva de capital</h2>
        <p className="text-sm text-zinc-400">
          {formatUsd(rules.initialCapital, { decimals: 0 })} iniciales por participante ·{' '}
          {settledWeeks === 1 ? '1 semana liquidada' : `${settledWeeks} semanas liquidadas`}
          {hasProvisional && ' · la semana en curso, más tenue, es provisional'}
        </p>
      </header>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-300">
        {series.map((item) => (
          <li key={item.key} className="flex items-center gap-2">
            <span aria-hidden="true" className="h-0.5 w-4 shrink-0" style={swatchStyle(item)} />
            {item.name}
          </li>
        ))}
      </ul>

      <div
        ref={chartRef}
        tabIndex={0}
        role="img"
        aria-label={`Capital de ${series.map((item) => item.name).join(', ')} tras cada semana. Usa las flechas para recorrerlo; las cifras están también en la clasificación y el historial.`}
        onKeyDown={handleKeyDown}
        onBlur={hideReading}
        className="mt-2 h-80 w-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-zinc-500"
      />
    </section>
  );
}
