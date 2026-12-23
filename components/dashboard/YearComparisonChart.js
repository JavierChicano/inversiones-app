'use client';

import { useEffect, useRef } from 'react';
import * as echarts from '@/lib/charts/echarts';
import { formatNumber, formatSignedPercent } from '@/lib/utils/formatters';
import { axisDates } from './progressionBubbles';
import { CARD_COLOR, INVESTED_COLOR, OVERLAY_Z, SECOND_LINE_DASH, SECOND_LINE_SWATCH, VALUE_COLOR, findNearestIndex } from './progressionStyle';

const AXIS_ROOM = 48;
const LABEL_GAP = 10;

/** Punto de la curva más cercano a `ts`; null si `ts` queda fuera de ella (más de un paso) */
function readAt(curve, ts) {
  if (curve.length === 0) return null;
  const step = (curve[curve.length - 1].ts - curve[0].ts) / Math.max(1, curve.length - 1);
  const point = curve[findNearestIndex(curve.map((item) => item.ts), ts)];
  return Math.abs(point.ts - ts) <= step ? point.pct : null;
}

/**
 * Rendimiento acumulado de un periodo y el de las mismas fechas del año anterior, en % y los dos
 * desde 0. Mismo alto y mismos colores que el gráfico de valor, al que sustituye.
 * @param {{ comparison: object, wholeYear: boolean }} props - `comparison`: el de `useYearComparison`
 */
export default function YearComparisonChart({ comparison, wholeYear }) {
  const chartRef = useRef(null);
  const chartInstance = useRef(null);
  const activeIndex = useRef(null); // punto que se lee con el teclado
  const lastIndex = useRef(0);

  useEffect(() => {
    const container = chartRef.current;
    if (!container) return undefined;

    const { current, previous, rest, from, to, year } = comparison;
    const before = [...previous, ...rest.slice(1)];
    const end = current[current.length - 1];
    const previousEnd = previous[previous.length - 1];
    // Serie invisible con todas las fechas: el tooltip y las flechas recorren también lo que solo
    // tiene el año anterior
    const cursor = [...current, ...before.filter((point) => point.ts > end.ts)];
    activeIndex.current = null;
    lastIndex.current = cursor.length - 1;

    const chart = echarts.init(container);
    chartInstance.current = chart;
    const fontFamily = getComputedStyle(container).fontFamily;
    const context = document.createElement('canvas').getContext('2d');
    context.font = `600 12px ${fontFamily}`;
    const labels = [
      { text: `${year} · ${formatSignedPercent(end.pct)}`, point: end, line: VALUE_COLOR, color: '#fafafa' },
      ...(previousEnd
        ? [{ text: `${year - 1} · ${formatSignedPercent(previousEnd.pct)}`, point: previousEnd, line: INVESTED_COLOR, color: '#a1a1aa' }]
        : []),
    ];
    const labelWidth = Math.ceil(Math.max(...labels.map(({ text }) => context.measureText(text).width))) + LABEL_GAP + 4;

    const tooltipHtml = (ts) => {
      const now = ts <= end.ts ? readAt(current, ts) : null;
      const then = readAt(before, ts);
      const row = (background, name, value) =>
        `<div style="display:flex;align-items:center;gap:8px;margin-top:4px"><span style="width:13px;height:2px;background:${background}"></span><span style="color:#a1a1aa">${name}</span><strong style="margin-left:auto;padding-left:16px">${value}</strong></div>`;
      return `<div style="font-size:12px;line-height:1.4;font-variant-numeric:tabular-nums">
        <div style="color:#a1a1aa">${new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}</div>
        ${now === null ? '' : row(VALUE_COLOR, year, formatSignedPercent(now))}
        ${then === null ? '' : row(SECOND_LINE_SWATCH, year - 1, formatSignedPercent(then))}
        ${now === null || then === null ? '' : row('transparent', 'Diferencia', `${formatNumber(now - then, { minimumFractionDigits: 2 })} puntos`)}
      </div>`;
    };

    let drawnWidth = 0;
    const render = () => {
      const width = container.clientWidth;
      if (!width || width === drawnWidth) return;
      drawnWidth = width;
      chart.resize();

      const narrow = width < 500;
      // Sitio a la derecha solo si el rótulo no cabe en lo que queda de año
      const done = Math.max(0.01, (end.ts - from) / (to - from));
      const right = Math.max(8, Math.ceil((labelWidth - (1 - done) * (width - AXIS_ROOM)) / done));
      const plotWidth = width - AXIS_ROOM - right;
      const firstOfMonth = Array.from({ length: 12 }, (_, month) => new Date(year, month, 1).getTime());
      const dates = wholeYear
        ? firstOfMonth.filter((_, month) => plotWidth >= 480 || month % 3 === 0)
        : axisDates(from, to, plotWidth, narrow ? 52 : 90);
      const line = (name, points, style, z) => ({
        name,
        type: 'line',
        data: points.map((point) => [point.ts, point.pct]),
        showSymbol: false,
        silent: true,
        lineStyle: { width: 2, join: 'round', ...style },
        itemStyle: { color: style.color, borderColor: CARD_COLOR, borderWidth: 2 },
        emphasis: { disabled: true },
        z,
      });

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
            axisPointer: { type: 'line', snap: true, lineStyle: { color: INVESTED_COLOR, type: 'solid', width: 1 } },
            formatter: (params) => {
              const item = params.find(({ seriesIndex }) => seriesIndex === 0) ?? params[0];
              return item ? tooltipHtml(item.value[0]) : '';
            },
          },
          grid: { left: 0, right, top: 16, bottom: 4, containLabel: true },
          xAxis: {
            type: 'time',
            min: from,
            max: to,
            axisLine: { onZero: false, lineStyle: { color: '#474747' } },
            axisTick: { show: false },
            splitLine: { show: false },
            axisLabel: {
              color: '#a1a1aa',
              customValues: dates,
              hideOverlap: true,
              ...(wholeYear && { align: 'left' }),
              formatter: (ts) => new Date(ts).toLocaleDateString('es-ES', wholeYear ? { month: 'short' } : { day: 'numeric', month: 'short' }),
            },
          },
          yAxis: {
            type: 'value',
            splitNumber: 4,
            axisLabel: { color: '#a1a1aa', formatter: (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatNumber(Math.abs(value))} %` },
            splitLine: { lineStyle: { color: '#26262b' } },
          },
          series: [
            { type: 'line', data: cursor.map((point) => [point.ts, point.pct]), showSymbol: false, silent: true, lineStyle: { opacity: 0 }, emphasis: { disabled: true } },
            line(String(year), current, { color: VALUE_COLOR }, 4),
            line(String(year - 1), previous, { color: INVESTED_COLOR, type: SECOND_LINE_DASH }, 3),
            line(`${year - 1}, después`, rest, { color: INVESTED_COLOR, type: SECOND_LINE_DASH, opacity: 0.45, width: 1.5 }, 2),
          ],
        },
        { notMerge: true }
      );

      // En píxeles: la línea del 0 %, el final de cada curva y su rótulo
      const toPixel = (point) => chart.convertToPixel({ gridIndex: 0 }, [point.ts, point.pct]);
      const [zeroX, zeroY] = toPixel({ ts: from, pct: 0 });
      const placed = labels.map((label) => {
        const [x, y] = toPixel(label.point);
        return { ...label, x, y, textY: y };
      });
      if (placed.length === 2 && Math.abs(placed[0].y - placed[1].y) < 18) {
        const [upper, lower] = placed[0].y <= placed[1].y ? placed : [placed[1], placed[0]];
        const middle = (upper.y + lower.y) / 2;
        upper.textY = middle - 9;
        lower.textY = middle + 9;
      }

      chart.setOption({
        graphic: [
          {
            type: 'group',
            silent: true,
            children: [
              { type: 'line', shape: { x1: zeroX, y1: zeroY, x2: width - right, y2: zeroY }, style: { stroke: '#52525b', lineWidth: 1 }, z: 1 },
              ...placed.flatMap(({ text, line: stroke, color, x, y, textY }) => [
                { type: 'circle', shape: { cx: x, cy: y, r: 4 }, style: { fill: stroke, stroke: CARD_COLOR, lineWidth: 2 }, z: OVERLAY_Z },
                {
                  type: 'text',
                  x: x + LABEL_GAP,
                  y: textY,
                  style: { text, fill: color, stroke: CARD_COLOR, lineWidth: 4, font: `600 12px ${fontFamily}`, textVerticalAlign: 'middle' },
                  z: OVERLAY_Z,
                },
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
  }, [comparison, wholeYear]);

  // Con el gráfico enfocado, las flechas recorren los puntos; se empieza por el de hoy
  const handleKeyDown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const today = comparison.current.length - 1;
    const step = event.key === 'ArrowLeft' ? -1 : 1;
    activeIndex.current = Math.max(0, Math.min(lastIndex.current, (activeIndex.current ?? today) + step));
    chartInstance.current?.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: activeIndex.current });
  };
  const hideReading = () => {
    chartInstance.current?.dispatchAction({ type: 'hideTip' });
    chartInstance.current?.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
  };

  return (
    <div
      ref={chartRef}
      tabIndex={0}
      role="img"
      aria-label={`Rendimiento acumulado en porcentaje de ${comparison.year} y de las mismas fechas de ${comparison.year - 1}. Usa las flechas para recorrerlo.`}
      onKeyDown={handleKeyDown}
      onBlur={hideReading}
      className="h-85 w-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-zinc-500"
    />
  );
}

/** Los mismos datos, un día por fila, del más reciente al más antiguo */
export function YearComparisonTable({ comparison }) {
  const { current, previous, year } = comparison;
  const lastOfDay = (curve) => new Map(curve.map((point) => [new Date(point.ts).toDateString(), point]));
  const before = lastOfDay(previous);
  const days = [...lastOfDay(current)].reverse();

  return (
    <div className="mt-2 max-h-56 overflow-auto">
      <table className="w-full text-sm tabular-nums">
        <thead className="text-xs text-zinc-500">
          <tr className="border-b border-zinc-800">
            <th className="py-2 pr-4 text-left font-medium">Día</th>
            <th className="px-4 py-2 text-right font-medium">{year}</th>
            <th className="px-4 py-2 text-right font-medium">{year - 1}</th>
          </tr>
        </thead>
        <tbody>
          {days.map(([day, point]) => {
            const then = before.get(day)?.pct ?? readAt(previous, point.ts);
            return (
              <tr key={day} className="border-b border-zinc-800/60 text-zinc-300">
                <td className="whitespace-nowrap py-2 pr-4">
                  {new Date(point.ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                </td>
                <td className="whitespace-nowrap px-4 py-2 text-right">{formatSignedPercent(point.pct)}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right">{then === null ? '—' : formatSignedPercent(then)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
