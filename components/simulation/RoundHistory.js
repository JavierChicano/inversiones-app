'use client';

import { BODY_ROW, CARD_ITEM, CARD_LIST, HEAD_ROW, TD_NUM, TD_TEXT, TH_NUM, TH_TEXT } from '@/components/dashboard/tableStyles';
import { buildHistoryCsv } from '@/lib/simulation/prompt';
import { formatPrice, formatSignedPercent } from '@/lib/utils/formatters';
import { AssetKindBadge, TradingViewLink } from './BetMarks';
import { CopyButton, ModelName } from './CurrentRound';
import { CARD, CARRIED_CLASS, DIRECTION_LABEL, EXIT_LABEL, carriedLabel, directionClass, formatDay, formatWeekRange, formatWeight, modelLabel, toneClass } from './simulationText';

const STATUS_LABEL = { open: 'Sin empezar', running: 'En curso', closing: 'Pendiente de liquidar', settled: 'Liquidada' };

function downloadCsv(content) {
  // El BOM hace que Excel lo abra como UTF-8
  const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `simulacion-ia-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const price = (value) => (value === null ? '–' : formatPrice(value));
const percent = (value) => (value === null ? '–' : formatSignedPercent(value));

/**
 * Cómo salió una apuesta: por una de sus órdenes (stop u objetivo), al cierre, sigue abierta porque
 * el modelo la repitió, o no llegó a entrar. Con una segunda línea para juzgarla: qué habría pasado
 * sin la orden que la cerró, o a qué precio esperaba entrar.
 * @returns {{ main: string, detail: string|null }}
 */
function exitOf(bet) {
  if (bet.netPct === null) return { main: '–', detail: null };
  if (bet.filled === false) return { main: 'Sin entrar', detail: `esperaba ${formatPrice(bet.entryLimit)}` };
  if (bet.exitReason) {
    return {
      main: `${EXIT_LABEL[bet.exitReason]} a ${formatPrice(bet.exit)}`,
      detail: `${bet.exitDate ? `${formatDay(bet.exitDate)} · ` : ''}sin él, ${formatSignedPercent(bet.withoutExitPct)}`,
    };
  }
  if (bet.keptPct >= 99.5) return { main: 'Se mantiene', detail: null };
  if (bet.keptPct > 0) return { main: 'Se mantiene en parte', detail: null };
  return { main: 'Al cierre', detail: null };
}

function CarriedBadge({ bet }) {
  const label = carriedLabel(bet);
  return label ? <span className={CARRIED_CLASS}>{label}</span> : null;
}

function DirectionBadge({ direction }) {
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${directionClass(direction)}`}>{DIRECTION_LABEL[direction]}</span>;
}

function RoundCard({ round, models }) {
  const entries = models
    .map((model) => ({ model, entry: round.entries.find((item) => item.model === model.key) }))
    .filter(({ entry }) => entry);

  return (
    <article className={CARD}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 pt-4 pb-2">
        <h3 className="font-semibold text-zinc-100">
          Semana {round.number} · {formatWeekRange(round.firstSession, round.lastSession)}
        </h3>
        <span className="text-xs text-zinc-500">{STATUS_LABEL[round.status]}</span>
        <span className="ml-auto flex gap-x-4 text-sm text-zinc-400">
          {round.benchmark && (
            <span>
              S&amp;P 500 <span className={`font-semibold tabular-nums ${toneClass(round.benchmark.pct)}`}>{percent(round.benchmark.pct)}</span>
            </span>
          )}
          {round.owner && (
            <span>
              Tú <span className={`font-semibold tabular-nums ${toneClass(round.owner.pct)}`}>{percent(round.owner.pct)}</span>
            </span>
          )}
        </span>
      </header>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH_TEXT}>Modelo</th>
              <th className={TH_NUM}>Semana</th>
              <th className={TH_TEXT}>Activo</th>
              <th className={TH_NUM}>Peso</th>
              <th className={TH_NUM}>Entrada</th>
              <th className={TH_NUM}>Máximo</th>
              <th className={TH_NUM}>Mínimo</th>
              <th className={TH_NUM}>Cierre</th>
              <th className={TH_TEXT}>Salida</th>
              <th className={TH_NUM}>Resultado</th>
            </tr>
          </thead>
          <tbody>
            {entries.flatMap(({ model, entry }) =>
              entry.bets.map((bet, index) => (
                <tr key={`${model.key}-${bet.ticker}`} className={BODY_ROW}>
                  <td className={`${TD_TEXT} max-w-52 py-2.5`}>
                    {index === 0 && (
                      <>
                        <ModelName model={model} />
                        <p className="mt-0.5 truncate text-xs text-zinc-500" title={modelLabel(entry)}>
                          {modelLabel(entry)}
                        </p>
                      </>
                    )}
                  </td>
                  <td className={`${TD_NUM} py-2.5 font-semibold ${toneClass(entry.netPct)}`}>{index === 0 && percent(entry.netPct)}</td>
                  <td className={`${TD_TEXT} max-w-xs py-2.5`}>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-zinc-100">{bet.ticker}</span>
                      <TradingViewLink ticker={bet.ticker} />
                      <AssetKindBadge type={bet.assetType} />
                      <DirectionBadge direction={bet.direction} />
                      <CarriedBadge bet={bet} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-zinc-500" title={bet.thesis}>
                      {bet.thesis}
                    </p>
                  </td>
                  <td className={`${TD_NUM} py-2.5 text-zinc-300`}>{formatWeight(bet.weight)}</td>
                  <td className={`${TD_NUM} py-2.5 text-zinc-300`}>{price(bet.entry)}</td>
                  <td className={`${TD_NUM} py-2.5 text-zinc-300`}>{price(bet.high)}</td>
                  <td className={`${TD_NUM} py-2.5 text-zinc-300`}>{price(bet.low)}</td>
                  <td className={`${TD_NUM} py-2.5 text-zinc-300`}>{price(bet.close)}</td>
                  <td className={`${TD_TEXT} py-2.5 whitespace-nowrap text-zinc-300`}>
                    {exitOf(bet).main}
                    {exitOf(bet).detail && <p className="mt-0.5 text-xs tabular-nums text-zinc-500">{exitOf(bet).detail}</p>}
                  </td>
                  <td className={`${TD_NUM} py-2.5 font-semibold ${toneClass(bet.netPct)}`}>{percent(bet.netPct)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ul className={`${CARD_LIST} px-4 pb-4`}>
        {entries.map(({ model, entry }) => (
          <li key={model.key} className={CARD_ITEM}>
            <div className="flex items-center gap-3">
              <ModelName model={model} />
              <span className={`ml-auto font-semibold tabular-nums ${toneClass(entry.netPct)}`}>{percent(entry.netPct)}</span>
            </div>
            <p className="mt-0.5 truncate text-xs text-zinc-500">{modelLabel(entry)}</p>
            {entry.bets.map((bet) => (
              <div key={bet.ticker} className="mt-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="font-semibold text-zinc-100">{bet.ticker}</span>
                  <TradingViewLink ticker={bet.ticker} />
                  <AssetKindBadge type={bet.assetType} />
                  <DirectionBadge direction={bet.direction} />
                  <span className="text-xs tabular-nums text-zinc-400">{formatWeight(bet.weight)}</span>
                  <CarriedBadge bet={bet} />
                  <span className={`ml-auto tabular-nums ${toneClass(bet.netPct)}`}>{percent(bet.netPct)}</span>
                </div>
                <p className="mt-0.5 text-xs tabular-nums text-zinc-500">
                  Entrada {price(bet.entry)} · cierre {price(bet.close)} · máx. {price(bet.high)} · mín. {price(bet.low)}
                </p>
                {bet.netPct !== null && (
                  <p className="mt-0.5 text-xs tabular-nums text-zinc-500">
                    {exitOf(bet).main}
                    {exitOf(bet).detail && ` · ${exitOf(bet).detail}`}
                  </p>
                )}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </article>
  );
}

/**
 * Semanas anteriores, de la más reciente a la más antigua, con el mini histórico de cada activo
 * (entrada, máximo, mínimo y cierre) y la exportación a CSV.
 */
export default function RoundHistory({ state }) {
  const past = state.rounds.filter((round) => round.weekStart !== state.phase.weekStart).reverse();
  const hasData = state.rounds.length > 0;
  const csv = hasData ? buildHistoryCsv(state.rounds) : '';

  return (
    <section aria-label="Historial">
      <header className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-lg font-semibold text-zinc-100">Historial</h2>
        <p className="text-sm text-zinc-400">Todas las apuestas con su entrada, máximo, mínimo, cierre y cómo salieron.</p>
        <span className="flex items-center gap-2 sm:ml-auto">
          <CopyButton text={csv} label="Copiar CSV" className={`btn-secondary min-w-34 px-3 py-1.5 text-xs ${hasData ? '' : 'pointer-events-none opacity-50'}`} />
          <button type="button" disabled={!hasData} onClick={() => downloadCsv(csv)} className="btn-secondary px-3 py-1.5 text-xs">
            Descargar CSV
          </button>
        </span>
      </header>

      {past.length === 0 ? (
        <div className={`${CARD} p-8 text-center`}>
          <p className="text-zinc-100">Todavía no hay semanas anteriores</p>
          <p className="mt-1 text-sm text-zinc-400">Cada semana que cierre aparecerá aquí con sus precios y resultados.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {past.map((round) => (
            <RoundCard key={round.id} round={round} models={state.models} />
          ))}
        </div>
      )}
    </section>
  );
}
