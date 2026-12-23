'use client';

import { useEffect, useRef, useState, useMemo } from 'react';
import * as echarts from '@/lib/charts/echarts';
import { useCache } from '@/context/CacheContext';
import { usePrivacy } from '@/context/PrivacyContext';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import { periodPerformance } from '@/lib/utils/periodPerformance';
import ProgressionChartSkeleton from '@/components/dashboard/ProgressionChartSkeleton';
import Amount from '@/components/Amount';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPrice,
  formatQuantity,
  formatSignedCurrency,
  formatSignedPercent,
} from '@/lib/utils/formatters';
import {
  DAY_MS,
  DEFAULT_PROGRESSION_RANGE,
  buildProgressionRequest,
  toInputDate,
} from './progressionRange';
import { BUBBLE_HEIGHT, axisDates, layoutBubbles } from './progressionBubbles';
import { fetchProgression } from './progressionRequest';
import {
  CARD_COLOR,
  INVESTED_COLOR,
  OVERLAY_Z,
  SECOND_LINE_DASH,
  SECOND_LINE_SWATCH,
  VALUE_COLOR,
  findNearestIndex,
} from './progressionStyle';
import { useYearComparison } from './useYearComparison';
import YearComparisonChart, { YearComparisonTable } from './YearComparisonChart';

const MASK = '•••••';

/** Importe corto para el eje: "20 k", "20,5 k", "850" */
function compactAmount(value) {
  return Math.abs(value) >= 1000 ? `${formatNumber(value / 1000)} k` : formatNumber(value);
}

/** El contenido del tooltip es HTML: los tickers los escribe el usuario */
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

const RANGES = [
  { value: '7d', short: '7 D', label: 'Últimos 7 días' },
  { value: '30d', short: '30 D', label: 'Últimos 30 días' },
  { value: '3m', short: '90 D', label: 'Últimos 90 días' },
  { value: '1y', short: '1 A', label: 'Último año' },
  { value: 'all', short: 'Todo', label: 'Desde el inicio' },
  { value: 'custom', short: 'Fechas', label: 'Elegir fechas' },
];
/** Frente al año pasado, «Todo» no tiene con qué compararse: en su sitio va el año natural */
const COMPARISON_RANGES = RANGES.map((range) =>
  range.value === 'all' ? { value: 'ytd', short: 'Año', label: 'Este año, desde el 1 de enero' } : range
);

/** Burbuja o punto con compras y ventas a la vez */
const MIXED_COLOR = '#f97316';
const SIDES = {
  BUY: { label: 'Compra', symbol: '▲', color: '#22c55e' },
  SELL: { label: 'Venta', symbol: '▼', color: '#ef4444' },
};
/** Operaciones que caben en el tooltip; del resto se dice cuántas son */
const TOOLTIP_OPERATIONS = 6;

const EMPTY_VIEW = { points: [], marks: [], performance: null, withYear: false };
const EMPTY_LIST = [];

/**
 * `data` y `transactions` son la serie del rango por defecto (30 días) que ya trae la página.
 * La página la deja además en la caché con la clave del gráfico (ver progressionRange.js), así
 * que al montarse no se vuelve a pedir; los demás rangos sí se piden bajo demanda.
 */
export default function ProgressionChart({ data, transactions = EMPTY_LIST, exchangeRate = 1.1 }) {
  const chartRef = useRef(null);
  const chartInstance = useRef(null);
  const activeIndex = useRef(0); // punto que se lee con el teclado
  const shownRange = useRef(null); // periodo cuya serie está ya en pantalla
  const [timeRange, setTimeRange] = useState(DEFAULT_PROGRESSION_RANGE);
  const [customRange, setCustomRange] = useState({ from: '', to: '' });
  // «Valor» o «Frente a <año pasado>», cada uno con su periodo: al volver sigue el que había
  const [isComparing, setIsComparing] = useState(false);
  const [comparisonRange, setComparisonRange] = useState('ytd');
  const [showBubbles, setShowBubbles] = useState(true);
  const [tableOpen, setTableOpen] = useState(false);
  const [seriesData, setSeriesData] = useState(data || []);
  const [seriesTransactions, setSeriesTransactions] = useState(transactions || []);
  const [isSeriesLoading, setIsSeriesLoading] = useState(false);
  const { getCachedData, setCachedData, PROGRESSION_CACHE_DURATION } = useCache();
  const { hidden } = usePrivacy();
  const customRangeQueryKey =
    timeRange === 'custom' ? `${customRange.from || ''}|${customRange.to || ''}` : '';

  // La serie llega en USD; se pinta en la moneda principal (Perfil). `exchangeRate` = USD por EUR.
  const { currency } = useMainCurrency();
  const usdToMain = currency === 'USD' || !(exchangeRate > 0) ? 1 : 1 / exchangeRate;

  // Si la página entrega una serie nueva sin remontar el gráfico, solo sustituye a la mostrada
  // cuando se está viendo el rango por defecto (el que trae la página); con otro rango elegido
  // no debe pisar lo que el usuario está mirando. Se deriva durante el render, no en un efecto.
  const [syncedData, setSyncedData] = useState(data);
  const [syncedTransactions, setSyncedTransactions] = useState(transactions);
  if (syncedData !== data || syncedTransactions !== transactions) {
    setSyncedData(data);
    setSyncedTransactions(transactions);
    if (timeRange === DEFAULT_PROGRESSION_RANGE) {
      setSeriesData(data || []);
      setSeriesTransactions(transactions || []);
    }
  }

  useEffect(() => {
    if (!seriesData || seriesData.length === 0) return;

    const sorted = [...seriesData].sort((a, b) => new Date(a.date) - new Date(b.date));
    const firstDate = new Date(sorted[0].date);
    const now = new Date();

    setCustomRange((prev) => {
      const next = {
        from: prev.from || toInputDate(firstDate),
        to: prev.to || toInputDate(now),
      };

      if (prev.from === next.from && prev.to === next.to) {
        return prev;
      }

      return next;
    });
  }, [seriesData]);

  useEffect(() => {
    const token = localStorage.getItem('auth_token');
    if (!token) return;

    const request = buildProgressionRequest(timeRange, customRange);
    if (!request) return;

    // Para el rango por defecto la página ya dejó aquí la serie que cargó (misma clave), así
    // que al montar el gráfico no se repite la petición.
    const { cacheKey } = request;
    const rangeKey = `${timeRange}|${customRangeQueryKey}`;
    const cached = getCachedData(cacheKey);
    if (cached) {
      shownRange.current = rangeKey;
      setSeriesData(cached.progression || []);
      setSeriesTransactions(cached.transactions || []);
      setIsSeriesLoading(false);
      return;
    }

    let isCancelled = false;

    // Al cambiar de periodo no se enseña mientras tanto el anterior; si solo se recargan los datos
    // del mismo periodo (`data` nueva de la página), se deja lo que hay hasta que llegan
    if (shownRange.current !== rangeKey) {
      shownRange.current = null;
      setSeriesData([]);
      setSeriesTransactions([]);
      setIsSeriesLoading(true);
    }

    const loadProgression = async () => {
      try {
        const payload = await fetchProgression(request, { token, getCachedData, setCachedData, ttl: PROGRESSION_CACHE_DURATION });
        if (isCancelled) return;

        setSeriesData(payload.progression || []);
        setSeriesTransactions(payload.transactions || []);
        shownRange.current = rangeKey;
      } catch (error) {
        console.error('Error cargando progresion por rango:', error);
      } finally {
        if (!isCancelled) {
          setIsSeriesLoading(false);
        }
      }
    };

    loadProgression();

    return () => {
      isCancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeRange, customRangeQueryKey, data]);

  const {
    comparison,
    loading: isComparisonLoading,
    error: comparisonError,
  } = useYearComparison({ enabled: isComparing, range: comparisonRange, customRange, version: data });
  const activeRange = isComparing ? comparisonRange : timeRange;
  // El año del que se habla: el anterior a aquel en que acaba el periodo
  const previousYear = (isComparing && comparison ? comparison.year : new Date().getFullYear()) - 1;

  // Todo lo que pinta el gráfico, en la moneda principal
  const view = useMemo(() => {
    // El servidor ya envía solo los puntos que caben según el periodo (ver progressionRange.js)
    const points = (seriesData || [])
      .map((item) => ({
        ts: new Date(item.date).getTime(),
        value: Number.isFinite(item.value) ? item.value * usdToMain : null,
        invested: Number.isFinite(item.invested) ? item.invested * usdToMain : null,
        // P&L realizado acumulado (ventas) hasta ese punto; si el servidor no lo envía, 0
        realized: Number.isFinite(item.realizedGain) ? item.realizedGain * usdToMain : 0,
      }))
      .filter((item) => Number.isFinite(item.ts))
      .sort((a, b) => a.ts - b.ts);

    if (points.length === 0) return EMPTY_VIEW;

    const spanDays = (points[points.length - 1].ts - points[0].ts) / DAY_MS;
    const timestamps = points.map((point) => point.ts);

    // Cada operación va en el punto de la línea más cercano a su fecha
    const operationsByIndex = new Map();
    for (const tx of seriesTransactions) {
      const ts = new Date(tx.date).getTime();
      if (!(ts >= timestamps[0] && ts <= timestamps[timestamps.length - 1])) continue;

      const index = findNearestIndex(timestamps, ts);
      if (points[index].value === null) continue;
      if (!operationsByIndex.has(index)) operationsByIndex.set(index, []);
      operationsByIndex.get(index).push({ ...tx, ts });
    }

    return {
      points,
      marks: [...operationsByIndex]
        .map(([index, operations]) => ({ index, operations }))
        .sort((a, b) => a.index - b.index),
      performance: periodPerformance(points),
      withYear: spanDays > 180,
    };
  }, [seriesData, seriesTransactions, usdToMain]);

  useEffect(() => {
    const container = chartRef.current;
    const { points, marks, withYear } = view;
    if (isComparing || !container || points.length === 0) return;

    const chart = echarts.init(container);
    chartInstance.current = chart;
    activeIndex.current = points.length - 1;

    const fontFamily = getComputedStyle(container).fontFamily;
    const context = document.createElement('canvas').getContext('2d');
    const measure = (text) => {
      context.font = `600 12px ${fontFamily}`;
      return context.measureText(text).width;
    };
    const money = (value) => (hidden ? MASK : formatCurrency(value, currency, { decimals: 0 }));
    const last = points[points.length - 1];
    let bubbles = [];
    let pixels = [];

    // Operaciones que cuenta la lectura de un punto: las de la burbuja que tiene encima o las suyas
    const operationsAt = (index) => {
      const x = pixels[index]?.x;
      const bubble = bubbles.find((item) => x >= item.x && x <= item.x + item.width);
      if (bubble) return bubble.marks.flatMap((mark) => mark.operations);
      return marks.find((mark) => mark.index === index)?.operations ?? [];
    };

    const tooltipHtml = (index) => {
      const point = points[index];
      if (!point) return '';

      const row = (key, name, value) =>
        `<div style="display:flex;align-items:center;gap:8px;margin-top:4px">${key}<span style="color:#a1a1aa">${name}</span><strong style="margin-left:auto;padding-left:16px">${value}</strong></div>`;
      const line = (background) => `<span style="width:13px;height:2px;background:${background}"></span>`;
      const amount = (value) => (hidden ? MASK : formatCurrency(value, currency));

      const operations = operationsAt(index);
      const shown = operations.slice(0, TOOLTIP_OPERATIONS).map((tx) => {
        const side = SIDES[tx.type] ?? SIDES.BUY;
        const date = new Date(tx.ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
        return `<div style="display:flex;align-items:center;gap:8px;margin-top:4px">
          <span style="width:12px;color:${side.color};font-size:9px;text-align:center">${side.symbol}</span>
          <span>${side.label} <strong>${escapeHtml(tx.ticker)}</strong></span>
          <span style="margin-left:auto;padding-left:16px;color:#a1a1aa">${hidden ? MASK : formatQuantity(tx.quantity)} × ${formatPrice(tx.pricePerUnit)} · ${date}</span>
        </div>`;
      });
      const more = operations.length - shown.length;

      return `<div style="font-size:12px;line-height:1.4;font-variant-numeric:tabular-nums">
        <div style="color:#a1a1aa">${new Date(point.ts).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', ...(withYear && { year: 'numeric' }) })}</div>
        ${point.value === null ? '' : row(line(VALUE_COLOR), 'Valor', amount(point.value))}
        ${point.invested === null ? '' : row(line(SECOND_LINE_SWATCH), 'Invertido', amount(point.invested))}
        ${shown.length > 0 ? `<div style="margin-top:8px;padding-top:4px;border-top:1px solid #3f3f46">${shown.join('')}${more > 0 ? `<div style="margin-top:4px;color:#a1a1aa">y ${more} más</div>` : ''}</div>` : ''}
      </div>`;
    };

    // Rótulos del final de cada línea; si se pisan, se separan lo justo
    const endLabels = () => {
      const labels = [
        { value: last.value, y: pixels[pixels.length - 1].valueY, color: '#fafafa' },
        { value: last.invested, y: pixels[pixels.length - 1].investedY, color: '#a1a1aa' },
      ]
        .filter((label) => label.value !== null)
        .sort((a, b) => a.y - b.y);
      if (labels.length === 2 && labels[1].y - labels[0].y < 16) {
        const middle = (labels[0].y + labels[1].y) / 2;
        labels[0].y = middle - 8;
        labels[1].y = middle + 8;
      }
      return labels.map((label) => ({
        type: 'text',
        x: pixels[pixels.length - 1].x + 10,
        y: label.y,
        style: { text: money(label.value), fill: label.color, font: `600 12px ${fontFamily}`, textVerticalAlign: 'middle' },
      }));
    };

    const dot = (x, y, r, color) => ({
      type: 'circle',
      shape: { cx: x, cy: y, r },
      style: { fill: color, stroke: CARD_COLOR, lineWidth: 2 },
    });

    const bubbleElements = (bubble) => {
      const sides = new Set(bubble.parts.map((part) => part.type));
      const color = sides.size > 1 ? MIXED_COLOR : SIDES[bubble.parts[0].type].color;
      const center = bubble.y + BUBBLE_HEIGHT / 2;
      const stemX = Math.max(bubble.x + 12, Math.min(bubble.x + bubble.width - 12, bubble.anchor.x));

      return [
        {
          type: 'line',
          shape: { x1: stemX, y1: bubble.y + BUBBLE_HEIGHT, x2: bubble.anchor.x, y2: bubble.anchor.y - 6 },
          style: { stroke: color, lineWidth: 1, opacity: 0.55 },
        },
        {
          type: 'rect',
          shape: { x: bubble.x, y: bubble.y, width: bubble.width, height: BUBBLE_HEIGHT, r: BUBBLE_HEIGHT / 2 },
          style: { fill: '#1c1c20', stroke: `${color}99`, lineWidth: 1, shadowBlur: 10, shadowColor: 'rgba(0, 0, 0, 0.5)', shadowOffsetY: 2 },
        },
        ...bubble.parts.flatMap((part) => {
          const x = bubble.x + part.badgeX;
          const up = part.type === 'BUY' ? 1 : -1;
          return [
            { type: 'circle', shape: { cx: x, cy: center, r: 8 }, style: { fill: SIDES[part.type].color } },
            {
              type: 'polygon',
              shape: { points: [[x - 3.5, center + 2.2 * up], [x + 3.5, center + 2.2 * up], [x, center - 3.3 * up]] },
              style: { fill: '#09090b' },
            },
            {
              type: 'text',
              x: bubble.x + part.textX,
              y: center + 0.5,
              style: { text: part.text, fill: '#fafafa', font: `600 12px ${fontFamily}`, textVerticalAlign: 'middle' },
            },
          ];
        }),
      ];
    };

    let drawnWidth = 0;
    const render = () => {
      const width = container.clientWidth;
      if (!width || width === drawnWidth) return;
      drawnWidth = width;
      chart.resize();

      const narrow = width < 500;
      const labelRoom = Math.ceil(Math.max(measure(money(last.value ?? 0)), measure(money(last.invested ?? 0)))) + 14;
      const dates = axisDates(points[0].ts, last.ts, width - labelRoom - 50, narrow ? 52 : 90);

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
            formatter: (params) => (params.length > 0 ? tooltipHtml(params[0].dataIndex) : ''),
          },
          // Arriba queda sitio para una burbuja aunque la línea toque el techo del gráfico
          grid: { left: 0, right: labelRoom, top: 44, bottom: 4, containLabel: true },
          xAxis: {
            type: 'time',
            min: points[0].ts,
            max: last.ts,
            axisLine: { lineStyle: { color: '#474747' } },
            axisTick: { show: false },
            splitLine: { show: false },
            axisLabel: {
              color: '#a1a1aa',
              customValues: dates,
              hideOverlap: true,
              formatter: (ts) =>
                new Date(ts).toLocaleDateString('es-ES', withYear ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' }),
            },
          },
          yAxis: {
            type: 'value',
            scale: true, // El rango se ajusta a los datos en lugar de empezar en 0
            splitNumber: 4,
            axisLabel: { color: '#a1a1aa', formatter: (value) => (hidden ? MASK : compactAmount(value)) },
            splitLine: { lineStyle: { color: '#26262b' } },
          },
          series: [
            {
              name: 'Valor',
              type: 'line',
              data: points.map((point) => [point.ts, point.value]),
              showSymbol: false,
              symbol: 'circle',
              symbolSize: 10,
              itemStyle: { color: VALUE_COLOR, borderColor: CARD_COLOR, borderWidth: 2 },
              lineStyle: { color: VALUE_COLOR, width: 2, join: 'round', cap: 'round' },
              areaStyle: { color: VALUE_COLOR, opacity: 0.1, origin: 'start' },
              emphasis: { lineStyle: { width: 2 } },
              z: 3,
            },
            {
              // Lo invertido cambia de golpe con cada operación: escalones, no una curva
              name: 'Invertido',
              type: 'line',
              step: 'end',
              data: points.map((point) => [point.ts, point.invested]),
              showSymbol: false,
              itemStyle: { color: INVESTED_COLOR },
              lineStyle: { color: INVESTED_COLOR, width: 2, type: SECOND_LINE_DASH },
              emphasis: { lineStyle: { width: 2 } },
              z: 2,
            },
          ],
        },
        { notMerge: true }
      );

      // Encima de las líneas, en píxeles: puntos, burbujas y rótulos finales
      const toPixel = (ts, value) => (value === null ? null : chart.convertToPixel({ gridIndex: 0 }, [ts, value])[1]);
      pixels = points.map((point) => ({
        x: chart.convertToPixel({ gridIndex: 0 }, [point.ts, point.value ?? point.invested ?? 0])[0],
        valueY: toPixel(point.ts, point.value),
        investedY: toPixel(point.ts, point.invested),
      }));
      const topBetween = (from, to) => {
        const first = Math.max(0, pixels.findIndex((pixel) => pixel.x >= from) - 1);
        const after = pixels.findIndex((pixel) => pixel.x > to);
        const under = pixels.slice(first, after === -1 ? pixels.length : after + 1);
        return Math.min(...under.flatMap((pixel) => [pixel.valueY, pixel.investedY]).filter((y) => y !== null));
      };
      const placedMarks = marks.map((mark) => ({ ...mark, x: pixels[mark.index].x, y: pixels[mark.index].valueY }));
      bubbles = showBubbles
        ? layoutBubbles(placedMarks, { left: 0, right: width, maxNames: narrow ? 1 : 3, measure, topBetween })
        : [];

      const dotColor = ({ operations }) => {
        const types = new Set(operations.map((operation) => operation.type));
        return types.size > 1 ? MIXED_COLOR : (SIDES[operations[0].type] ?? SIDES.BUY).color;
      };

      chart.setOption({
        graphic: [
          {
            type: 'group',
            silent: true,
            children: [
              ...bubbles.flatMap(bubbleElements),
              ...placedMarks.map((mark) => dot(mark.x, mark.y, narrow ? 4 : 5, dotColor(mark))),
              ...(last.value === null ? [] : [dot(pixels[pixels.length - 1].x, pixels[pixels.length - 1].valueY, 4, VALUE_COLOR)]),
              ...endLabels(),
            ].map((element) => ({ silent: true, z: OVERLAY_Z, ...element })),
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
  }, [view, isSeriesLoading, isComparing, showBubbles, hidden, currency]);

  // Con el gráfico enfocado, las flechas recorren los puntos
  const moveReading = (step) => {
    activeIndex.current = Math.max(0, Math.min(view.points.length - 1, activeIndex.current + step));
    chartInstance.current?.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: activeIndex.current });
  };
  const handleKeyDown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    moveReading(event.key === 'ArrowLeft' ? -1 : 1);
  };
  const hideReading = () => {
    chartInstance.current?.dispatchAction({ type: 'hideTip' });
    chartInstance.current?.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
  };

  const { performance } = view;
  const dateInputClass =
    'h-8 min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-800 scheme-dark px-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500 sm:flex-none';

  return (
    <section aria-label="Progresión de la cartera" className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 sm:p-6">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <h3 className="text-lg font-semibold text-white">Progresión</h3>
          {/* Alto reservado: en móvil la frase ocupa dos líneas y cambia al elegir otro periodo */}
          <p className="mt-0.5 min-h-10 text-sm tabular-nums text-zinc-500 sm:min-h-5">
            {isComparing ? (
              <ComparisonSummary comparison={comparison} loading={isComparisonLoading} wholeYear={comparisonRange === 'ytd'} />
            ) : isSeriesLoading ? (
              'Calculando el rendimiento del periodo…'
            ) : performance ? (
              <>
                Rendimiento del periodo{' '}
                <span className={`font-semibold ${performance.netGain >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                  {performance.netGainPct !== null ? formatSignedPercent(performance.netGainPct) : 'N/D'}
                </span>{' '}
                (<Amount>{formatSignedCurrency(performance.netGain, currency)}</Amount>), sin contar aportaciones
              </>
            ) : (
              'Sin datos suficientes para calcular el rendimiento del periodo'
            )}
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <Segmented
            label="Qué se dibuja"
            options={[
              { value: false, short: 'Valor', label: 'Valor de la cartera e importe invertido' },
              { value: true, short: `Frente a ${previousYear}`, label: 'Rendimiento frente a las mismas fechas del año anterior' },
            ]}
            value={isComparing}
            onChange={(next) => {
              setIsComparing(next);
              setTableOpen(false);
            }}
          />
          <Segmented
            label="Periodo"
            options={isComparing ? COMPARISON_RANGES : RANGES}
            value={activeRange}
            onChange={isComparing ? setComparisonRange : setTimeRange}
          />
        </div>
      </div>

      <div className="mb-2 mt-3 flex min-h-14 flex-wrap content-start items-center justify-between gap-x-4 gap-y-2 sm:min-h-8">
        <ul aria-label="Leyenda" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
          <li className="flex items-center gap-1.5">
            <span className="h-0.5 w-[13px]" style={{ background: VALUE_COLOR }} />
            {isComparing ? previousYear + 1 : 'Valor'}
          </li>
          {(!isComparing || comparison?.previous.length > 0) && (
            <li className="flex items-center gap-1.5">
              <span className="h-0.5 w-[13px]" style={{ background: SECOND_LINE_SWATCH }} />
              {isComparing ? previousYear : 'Invertido'}
            </li>
          )}
          {!isComparing &&
            Object.values(SIDES).map((side) => (
              <li key={side.label} className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: side.color }} />
                {side.label}
              </li>
            ))}
        </ul>

        <div className="flex flex-wrap items-center gap-2">
          {activeRange === 'custom' && (
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <input
                type="date"
                aria-label="Desde"
                value={customRange.from}
                onChange={(e) => setCustomRange((prev) => ({ ...prev, from: e.target.value }))}
                className={dateInputClass}
              />
              <span className="text-sm text-zinc-500">a</span>
              <input
                type="date"
                aria-label="Hasta"
                value={customRange.to}
                onChange={(e) => setCustomRange((prev) => ({ ...prev, to: e.target.value }))}
                className={dateInputClass}
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowBubbles((prev) => !prev)}
            disabled={isComparing}
            aria-pressed={showBubbles && !isComparing}
            title={isComparing ? 'Las compras y ventas solo salen en «Valor»' : showBubbles ? 'Ocultar las burbujas de compra y venta' : 'Mostrar las burbujas de compra y venta'}
            className={`inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-300 disabled:cursor-not-allowed disabled:opacity-40 ${
              showBubbles && !isComparing ? 'sky-selected' : 'border-zinc-700/80 text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Burbujas
          </button>
        </div>
      </div>

      {isComparing ? (
        isComparisonLoading ? (
          <ProgressionChartSkeleton />
        ) : !comparison || comparison.current.length === 0 ? (
          <div className="flex h-85 items-center justify-center text-sm text-zinc-500">
            {comparisonError ? 'No se pudo cargar la comparación' : 'Sin datos en este periodo'}
          </div>
        ) : (
          <YearComparisonChart comparison={comparison} wholeYear={comparisonRange === 'ytd'} />
        )
      ) : isSeriesLoading ? (
        <ProgressionChartSkeleton />
      ) : view.points.length === 0 ? (
        <div className="flex h-85 items-center justify-center text-sm text-zinc-500">Sin datos en este periodo</div>
      ) : (
        <div
          ref={chartRef}
          tabIndex={0}
          role="img"
          aria-label="Valor de la cartera e importe invertido a lo largo del periodo. Usa las flechas para recorrerlo."
          onKeyDown={handleKeyDown}
          onBlur={hideReading}
          className="h-85 w-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-zinc-500"
        />
      )}

      <details className="mt-3" open={tableOpen} onToggle={(event) => setTableOpen(event.currentTarget.open)}>
        <summary className="w-fit cursor-pointer text-xs text-zinc-500 transition-colors hover:text-zinc-300">Ver como tabla</summary>
        {tableOpen && !isComparing && <ProgressionTable view={view} currency={currency} />}
        {tableOpen && isComparing && comparison && <YearComparisonTable comparison={comparison} />}
      </details>
    </section>
  );
}

/** Grupo de botones del que se elige uno */
function Segmented({ label, options, value, onChange }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 rounded-full border border-zinc-700/80 p-0.5">
      {options.map((option) => {
        const isSelected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            aria-label={option.label}
            title={option.label}
            onClick={() => onChange(option.value)}
            className={`flex-1 cursor-pointer whitespace-nowrap rounded-full border px-1.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-300 sm:px-3 ${
              isSelected ? 'sky-selected' : 'border-transparent text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {option.short}
          </button>
        );
      })}
    </div>
  );
}

/** «+2,83 % este año · −8,71 % el año pasado a 14 de marzo · 11,54 puntos mejor» */
function ComparisonSummary({ comparison, loading, wholeYear }) {
  if (loading) return 'Comparando con el año pasado…';
  if (!comparison || comparison.currentPct === null) return 'Sin datos suficientes para calcular el rendimiento del periodo';

  const { current, currentPct, previousPct, year } = comparison;
  const percent = (value) => (
    <span className={`font-semibold ${value >= 0 ? 'text-green-500' : 'text-red-500'}`}>{formatSignedPercent(value)}</span>
  );
  const now = (
    <>
      {percent(currentPct)} {wholeYear ? 'este año' : 'en el periodo'}
    </>
  );
  if (previousPct === null) {
    return (
      <>
        {now} · sin datos de esas fechas de {year - 1} para comparar
      </>
    );
  }

  // Con los dos redondeados, para que la resta cuadre con lo que se lee
  const difference = Number(currentPct.toFixed(2)) - Number(previousPct.toFixed(2));
  const day = new Date(current[current.length - 1].ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
  return (
    <>
      {now} · {percent(previousPct)} {wholeYear ? `el año pasado a ${day}` : `en las mismas fechas de ${year - 1}`} ·{' '}
      {Math.abs(difference) < 0.005
        ? 'igual'
        : `${formatNumber(Math.abs(difference), { minimumFractionDigits: 2 })} puntos ${difference > 0 ? 'mejor' : 'peor'}`}
    </>
  );
}

/** Los mismos datos del gráfico, un día por fila (el último valor de cada día), del más reciente al más antiguo */
function ProgressionTable({ view, currency }) {
  const days = new Map();
  const dayOf = (ts) => toInputDate(new Date(ts));
  for (const point of view.points) days.set(dayOf(point.ts), { point, operations: [] });
  for (const mark of view.marks) {
    days.get(dayOf(view.points[mark.index].ts)).operations.push(...mark.operations);
  }

  return (
    <div className="mt-2 max-h-56 overflow-auto">
      <table className="w-full text-sm tabular-nums">
        <thead className="text-xs text-zinc-500">
          <tr className="border-b border-zinc-800">
            <th className="py-2 pr-4 text-left font-medium">Día</th>
            <th className="px-4 py-2 text-right font-medium">Valor</th>
            <th className="px-4 py-2 text-right font-medium">Invertido</th>
            <th className="py-2 pl-4 text-left font-medium">Operaciones</th>
          </tr>
        </thead>
        <tbody>
          {[...days].reverse().map(([day, { point, operations }]) => (
            <tr key={day} className="border-b border-zinc-800/60 text-zinc-300">
              <td className="whitespace-nowrap py-2 pr-4">{formatDate(point.ts)}</td>
              <td className="whitespace-nowrap px-4 py-2 text-right">
                {point.value === null ? '—' : <Amount>{formatCurrency(point.value, currency)}</Amount>}
              </td>
              <td className="whitespace-nowrap px-4 py-2 text-right">
                {point.invested === null ? '—' : <Amount>{formatCurrency(point.invested, currency)}</Amount>}
              </td>
              <td className="py-2 pl-4 text-zinc-400">
                {operations.map((tx) => `${(SIDES[tx.type] ?? SIDES.BUY).label} ${tx.ticker}`).join(', ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
