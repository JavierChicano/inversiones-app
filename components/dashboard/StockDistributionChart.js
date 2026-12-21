'use client';

import { useEffect, useRef } from 'react';
import * as echarts from '@/lib/charts/echarts';
import { usePrivacy } from '@/context/PrivacyContext';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import Amount from '../Amount';
import { formatCurrency, formatPercent } from '@/lib/utils/formatters';

const MASK = '•••••';

/**
 * Colores de las porciones: vivos y sin rojos, rosas ni verdes (en la app el rojo es pérdida y el
 * verde ganancia). Es el orden más saturado que pasa el validador de la skill de visualización en
 * modo oscuro sobre el fondo de la tarjeta (#101012): banda de luminosidad, croma, contraste ≥ 3:1
 * y separación entre vecinas ≥ 8 con daltonismo y ≥ 15 sin él. En un anillo la última porción
 * toca a la primera, así que también se validó ese cierre para 3 a 10 porciones: todos pasan
 * (con 4, daltonismo 6,6, en la franja que la skill admite con codificación secundaria: cada
 * porción lleva su nombre fuera y un hueco de 2 px). Con pocas posiciones, las primeras son tres
 * familias bien distintas: violeta, celeste y naranja.
 */
const SLICE_COLORS = [
  '#7c3aed', // violeta
  '#0ea5e9', // celeste
  '#ea580c', // naranja
  '#3b82f6', // azul
  '#b45309', // ámbar
  '#818cf8', // índigo
  '#c2410c', // teja
  '#0284c7', // azul cielo oscuro
  '#ca8a04', // dorado
  '#0891b2', // cian
];
/** A partir de la undécima posición, las más pequeñas se juntan en "Otros" (gris neutro) */
const OTHERS_COLOR = '#71717a';
const OTHERS_LABEL = 'Otros';

/**
 * Porciones del anillo en orden alfabético de ticker, cada una con su color: el color sigue al
 * activo y no a su tamaño, así que no cambia cuando cambian los precios. Con más posiciones que
 * colores, las menores se agrupan en "Otros".
 * @param {Array<{ ticker: string, currentValue: number }>} positions
 */
function buildSlices(positions) {
  const bySize = [...positions].sort((a, b) => b.currentValue - a.currentValue);
  const named = bySize.slice(0, SLICE_COLORS.length).sort((a, b) => a.ticker.localeCompare(b.ticker));
  const rest = bySize.slice(SLICE_COLORS.length);

  const slices = named.map((item, index) => ({
    value: item.currentValue,
    name: item.ticker,
    itemStyle: { color: SLICE_COLORS[index] },
  }));

  if (rest.length > 0) {
    slices.push({
      value: rest.reduce((sum, item) => sum + item.currentValue, 0),
      name: OTHERS_LABEL,
      itemStyle: { color: OTHERS_COLOR },
    });
  }

  return slices;
}

/** Hueco horizontal que necesita una etiqueta exterior (nombre y porcentaje) junto al anillo */
const LABEL_ROOM = 92;
/** Por debajo de este radio el anillo no luce: se quitan las etiquetas exteriores */
const MIN_OUTER = 90;

/**
 * Dónde y de qué tamaño va el anillo, en píxeles, según el sitio que hay:
 * - "wide": leyenda a la derecha y etiquetas fuera (tarjeta ancha);
 * - "stacked": leyenda debajo y etiquetas fuera;
 * - "compact": leyenda debajo con el porcentaje y sin etiquetas fuera (móvil), anillo más grande.
 * El total del centro toma el mayor tamaño de letra que cabe en el hueco.
 * @param {number} width
 * @param {number} height
 * @param {number} totalLength - caracteres de la cifra del centro
 */
function computeLayout(width, height, totalLength) {
  const LEGEND_RIGHT_WIDTH = 96;
  const LEGEND_BOTTOM_HEIGHT = 44;

  const wideCx = (width - LEGEND_RIGHT_WIDTH) / 2;
  const wideOuter = Math.min(height / 2 - 30, wideCx - LABEL_ROOM);

  const stackedCy = (height - LEGEND_BOTTOM_HEIGHT) / 2;
  const stackedOuter = Math.min(stackedCy - 26, width / 2 - LABEL_ROOM);

  let layout;
  if (wideOuter >= MIN_OUTER + 10) {
    layout = { legend: 'right', outsideLabels: true, center: [wideCx, height / 2], outer: wideOuter };
  } else if (stackedOuter >= MIN_OUTER) {
    layout = { legend: 'bottom', outsideLabels: true, center: [width / 2, stackedCy], outer: stackedOuter };
  } else {
    const outer = Math.max(40, Math.min(stackedCy - 8, width / 2 - 8));
    layout = { legend: 'bottom', outsideLabels: false, center: [width / 2, stackedCy], outer };
  }

  const inner = Math.round(layout.outer * 0.69);
  // Cifras en negrita: unas 0,6 em de ancho por carácter; se deja un margen dentro del hueco
  const fitting = Math.floor((inner * 2 * 0.84) / (Math.max(totalLength, 1) * 0.6));
  return { ...layout, outer: Math.round(layout.outer), inner, totalFontSize: Math.max(13, Math.min(24, fitting)) };
}

export default function StockDistributionChart({ data, exchangeRate = 1.1 }) {
  const chartRef = useRef(null);
  const chartInstance = useRef(null);
  const { hidden } = usePrivacy();
  const { currency, fromUsd } = useMainCurrency();

  const totalValueUSD = data
    ? data.reduce((sum, item) => sum + item.currentValue, 0)
    : 0;

  // Los valores llegan en USD; el gráfico los enseña en la moneda principal, como el resto de la Vista General
  const toMainText = (usd) => formatCurrency(fromUsd(usd, exchangeRate), currency);

  const summaryItems = data
    ? [
        {
          key: 'STOCK',
          label: 'Acciones',
          color: '#3b82f6',
          value: data.filter((item) => item.type === 'STOCK').reduce((sum, item) => sum + item.currentValue, 0),
        },
        {
          key: 'CRYPTO',
          label: 'Cripto',
          color: '#eab308',
          value: data.filter((item) => item.type === 'CRYPTO').reduce((sum, item) => sum + item.currentValue, 0),
        },
      ]
    : [];

  useEffect(() => {
    if (!chartRef.current) return;

    // Si no hay datos, no inicializar el gráfico
    if (!data || data.length === 0) return;

    // Inicializar o reutilizar instancia existente
    if (!chartInstance.current) {
      chartInstance.current = echarts.init(chartRef.current);
    }

    const chart = chartInstance.current;
    const slices = buildSlices(data);
    const totalText = hidden ? MASK : toMainText(totalValueUSD);
    const percentByName = Object.fromEntries(
      slices.map((slice) => [slice.name, totalValueUSD > 0 ? (slice.value / totalValueUSD) * 100 : 0])
    );

    // Disposición calculada con el tamaño real del contenedor (cambia con la tarjeta, no con la ventana)
    const render = () => {
      const { clientWidth: width, clientHeight: height } = chartRef.current ?? {};
      if (!width || !height) return;

      const layout = computeLayout(width, height, totalText.length);
      chart.setOption(buildOption(layout));
      chart.resize();
    };

    const buildOption = (layout) => ({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(0, 0, 0, 0.9)',
        borderColor: '#333',
        textStyle: {
          color: '#fff',
        },
        formatter: (params) => {
          return `
            <strong>${params.name}</strong><br/>
            Valor: ${hidden ? MASK : toMainText(params.value)}<br/>
            Porcentaje: ${formatPercent(params.percent)}
          `;
        },
      },
      legend: {
        // Solo las porciones: la serie del total no es una entrada de la leyenda
        data: slices.map((slice) => slice.name),
        // Valores explícitos en las dos disposiciones: setOption fusiona y un undefined no borraría el anterior
        orient: layout.legend === 'right' ? 'vertical' : 'horizontal',
        left: layout.legend === 'right' ? 'auto' : 'center',
        right: layout.legend === 'right' ? 0 : 'auto',
        top: layout.legend === 'right' ? 'middle' : 'auto',
        bottom: layout.legend === 'right' ? 'auto' : 0,
        itemGap: 14,
        // Sin etiquetas fuera del anillo (pantallas estrechas), la leyenda lleva el porcentaje
        formatter: (name) =>
          layout.outsideLabels ? name : `${name} · ${formatPercent(percentByName[name] ?? 0, 1)}`,
        textStyle: {
          color: '#a1a1aa',
        },
      },
      series: [
        // El total, centrado por ECharts en el hueco del anillo: una serie transparente con el
        // mismo centro y una sola etiqueta en su centro. Sigue al anillo sea cual sea el ancho, el
        // diseño o lo larga que sea la cifra, sin posiciones a mano.
        {
          id: 'total',
          name: 'Total',
          type: 'pie',
          center: layout.center,
          radius: [0, layout.inner],
          silent: true,
          legendHoverLink: false,
          tooltip: { show: false },
          emphasis: { disabled: true },
          itemStyle: { color: 'transparent' },
          labelLine: { show: false },
          label: {
            show: true,
            position: 'center',
            formatter: () => totalText,
            color: '#ffffff',
            fontSize: layout.totalFontSize,
            fontWeight: 'bold',
          },
          data: [{ value: 1, name: 'Total' }],
        },
        {
          id: 'slices',
          name: 'Stock Distribution',
          type: 'pie',
          radius: [layout.inner, layout.outer],
          center: layout.center,
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 10,
            borderColor: '#18181b',
            borderWidth: 2,
          },
          label: {
            show: layout.outsideLabels,
            position: 'outside',
            formatter: (params) => {
              // Mostrar nombre y porcentaje fuera del sector
              return `{name|${params.name}}\n{percent|${formatPercent(params.percent, 1)}}`;
            },
            rich: {
              name: {
                color: '#fff',
                fontSize: 14,
                fontWeight: 'bold',
                lineHeight: 20,
              },
              percent: {
                color: '#a1a1aa',
                fontSize: 12,
                lineHeight: 18,
              },
            },
          },
          emphasis: {
            scaleSize: 6,
            label: {
              show: layout.outsideLabels,
              fontSize: 16,
              fontWeight: 'bold',
            },
          },
          labelLine: {
            show: layout.outsideLabels,
            length: 12,
            length2: 10,
            lineStyle: {
              color: '#52525b',
              width: 1,
            },
          },
          data: slices,
        },
      ],
    });

    render();

    // El gráfico ocupa el alto que le deja la tarjeta: se recalcula con su contenedor, no solo con
    // la ventana (la rejilla del panel decide ese alto después de montarse)
    const resizeObserver = new ResizeObserver(render);
    resizeObserver.observe(chartRef.current);

    return () => {
      resizeObserver.disconnect();
      if (chartInstance.current) {
        chartInstance.current.dispose();
        chartInstance.current = null;
      }
    };
    // toMainText solo depende de exchangeRate y currency, que ya están en las dependencias
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, hidden, totalValueUSD, exchangeRate, currency]);

  const hasData = Boolean(data && data.length > 0);

  return (
    <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6 h-full flex flex-col">
      {/* Título y reparto acciones/cripto en una cabecera normal: antes el resumen flotaba en
          posición absoluta sobre el gráfico y tapaba las etiquetas de las porciones */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h3 className="text-white text-lg font-semibold">Stock</h3>
        {hasData && (
          <ul aria-label="Acciones frente a cripto" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            {summaryItems.map((item) => {
              const percentage = totalValueUSD > 0 ? (item.value / totalValueUSD) * 100 : 0;

              return (
                <li key={item.key} className="flex items-center gap-2 whitespace-nowrap">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                  <span className="text-zinc-400">{item.label}</span>
                  <span className="font-semibold tabular-nums text-zinc-100">
                    <Amount>{toMainText(item.value)}</Amount> · {formatPercent(percentage, 1)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {hasData ? (
        // El gráfico llena el resto de la tarjeta (con un mínimo en móvil, donde la tarjeta no tiene alto fijo)
        <div className="relative mt-2 min-h-80 flex-1 lg:min-h-72">
          <div ref={chartRef} className="absolute inset-0" />
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-zinc-500 text-center">Gráfico sin datos</p>
        </div>
      )}
    </div>
  );
}
