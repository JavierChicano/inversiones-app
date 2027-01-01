'use client';

import { Fragment, useState } from 'react';
import { HEAD_ROW, TH_NUM, TH_TEXT } from '@/components/dashboard/tableStyles';
import { buildHistoryCsv } from '@/lib/simulation/prompt';
import { formatPrice, formatSignedPercent } from '@/lib/utils/formatters';
import { CopyButton, ModelName } from './CurrentRound';
import { CARD, DIRECTION_LABEL, EXIT_LABEL, directionClass, formatFees, formatPoints, formatWeekRange, formatWeight, heatColor, toneClass } from './simulationText';

/** Semanas que se enseñan de entrada; las anteriores, al pedirlas */
const WEEKS_SHOWN = 12;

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

const percent = (value) => (Number.isFinite(value) ? formatSignedPercent(value) : '–');

/** Cómo salió una apuesta, en pocas palabras: por una orden, sigue abierta porque se repitió, al cierre o sin entrar */
function exitOf(bet) {
  if (bet.netPct === null) return '–';
  if (bet.filled === false) return 'Sin entrar';
  if (bet.exitReason) return `${EXIT_LABEL[bet.exitReason]} a ${formatPrice(bet.exit)}`;
  if (bet.keptPct >= 99.5) return 'Se mantiene';
  if (bet.keptPct > 0) return 'Se mantiene en parte';
  return 'Al cierre';
}

/** Resultado de una semana dentro de su celda: el color dice el signo y el tamaño; el recuadro, quién ganó */
function ResultCell({ value, best = false, provisional = false, children }) {
  return (
    <span
      className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 font-semibold tabular-nums text-zinc-100 ${best ? 'ring-1 ring-inset ring-zinc-200' : ''}`}
      style={{ backgroundColor: heatColor(value) }}
      title={best ? 'El mejor modelo de la semana' : undefined}
    >
      {children}
      <span className={`ml-auto ${provisional ? 'italic' : ''}`}>{percent(value)}</span>
    </span>
  );
}

/** Punto de color y nombre de un participante, con el estilo de texto de donde se ponga */
function ModelTag({ model, className = '' }) {
  return (
    <span className={`flex min-w-0 items-center gap-1.5 ${className}`.trim()}>
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: model.color }} />
      <span className="truncate">{model.name}</span>
    </span>
  );
}

function Caret({ open }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`h-4 w-4 transition-transform ${open ? 'rotate-90 text-zinc-100' : 'text-zinc-500'}`} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 4l4 4-4 4" />
    </svg>
  );
}

/**
 * Lo que se abre al pulsar una semana: las apuestas de cada modelo en una línea, lo que pagó en
 * comisiones y lo que hicieron sus órdenes, y la nota que se dejó. La semana entera, con tesis y
 * recorrido de precio, está en el selector de arriba: el enlace lleva a ella.
 */
function WeekDetail({ round, models, onOpenWeek }) {
  return (
    <div className="bg-zinc-900/60">
      <div className="grid sm:grid-cols-2 xl:grid-cols-4">
        {models.map((model) => {
          const entry = round.entries.find((item) => item.model === model.key);

          return (
            <div key={model.key} className="min-w-0 px-4 py-3.5 xl:border-l xl:border-zinc-800/60 xl:first:border-l-0">
              <div className="mb-2 flex items-center gap-3">
                <ModelName model={model} />
                <span className={`ml-auto shrink-0 font-semibold tabular-nums ${toneClass(entry?.netPct)}`}>{entry ? percent(entry.netPct) : 'No jugó'}</span>
              </div>

              {entry && (
                <>
                  <ul className="divide-y divide-zinc-800/50 border-t border-zinc-800/50 text-[13px]">
                    {entry.bets.map((bet) => (
                      <li key={bet.ticker} className="flex items-center gap-2 py-1.5">
                        <span className="font-semibold text-zinc-100">{bet.ticker}</span>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ${directionClass(bet.direction)}`}>{DIRECTION_LABEL[bet.direction]}</span>
                        <span className="min-w-0 truncate text-xs tabular-nums text-zinc-500" title={`${formatWeight(bet.weight)} · ${exitOf(bet)}`}>
                          {formatWeight(bet.weight)} · {exitOf(bet)}
                        </span>
                        <span className={`ml-auto shrink-0 tabular-nums ${toneClass(bet.netPct)}`}>{bet.filled === false ? '–' : percent(bet.netPct)}</span>
                      </li>
                    ))}
                  </ul>
                  {Number.isFinite(entry.feesPct) && (
                    <p className="mt-2 flex flex-wrap gap-x-3 text-xs tabular-nums text-zinc-500">
                      <span>
                        Comisiones <span className="text-zinc-300">{formatFees(entry.feesPct)}</span>
                      </span>
                      {entry.ordersPct === null ? (
                        <span>Sin órdenes</span>
                      ) : (
                        <span>
                          Órdenes <span className={toneClass(entry.ordersPct)}>{formatPoints(entry.ordersPct)}</span>
                        </span>
                      )}
                    </p>
                  )}
                  {entry.notes && (
                    <p className="mt-2 line-clamp-4 border-l-2 pl-2.5 text-xs text-zinc-400" style={{ borderLeftColor: model.color }} title={entry.notes}>
                      {entry.notes}
                    </p>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      <div className="border-t border-zinc-800/60 px-4 py-2.5">
        <button type="button" onClick={() => onOpenWeek(round.weekStart)} className="text-xs text-zinc-400 underline underline-offset-2 hover:text-zinc-200">
          Ver la semana {round.number} completa, con tesis y recorrido de precio
        </button>
      </div>
    </div>
  );
}

/**
 * Historial: una fila por semana y una columna por participante, de la más reciente a la más
 * antigua. El color de cada celda dice de un vistazo cómo fue la semana y el recuadro marca al
 * mejor modelo; al pulsar una fila se abre el resumen de sus apuestas. Debajo, el acumulado.
 * @param {{ state: object, onOpenWeek: (weekStart: string) => void }} props - `onOpenWeek` abre
 *   esa semana en el selector de arriba
 */
export default function RoundHistory({ state, onOpenWeek }) {
  const { models, standings, benchmark, owner } = state;
  const [opened, setOpened] = useState(null); // lunes de la semana desplegada
  const [showAll, setShowAll] = useState(false);

  const past = state.rounds.filter((round) => round.weekStart !== state.phase.weekStart).reverse();
  const shown = showAll ? past : past.slice(0, WEEKS_SHOWN);
  const hasData = state.rounds.length > 0;
  const csv = hasData ? buildHistoryCsv(state.rounds) : '';
  const toggle = (weekStart) => setOpened((current) => (current === weekStart ? null : weekStart));

  const netOf = (round, model) => round.entries.find((entry) => entry.model === model.key)?.netPct ?? null;
  const bestOf = (round) => {
    const results = models.map((model) => netOf(round, model)).filter(Number.isFinite);
    return results.length > 1 ? Math.max(...results) : null;
  };
  const totalOf = (model) => standings.find((standing) => standing.key === model.key);

  return (
    <section aria-label="Historial">
      <header className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-lg font-semibold text-zinc-100">Historial</h2>
        <p className="text-sm text-zinc-400">Resultado neto de cada semana. Pulsa una para ver sus apuestas.</p>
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
          <p className="mt-1 text-sm text-zinc-400">Cada semana que cierre aparecerá aquí, en una fila, con el resultado de cada participante.</p>
        </div>
      ) : (
        <>
          <div className={`${CARD} overflow-hidden`}>
            {/* Escritorio: semanas contra participantes */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className={HEAD_ROW}>
                    <th className={TH_TEXT}>Semana</th>
                    {models.map((model) => (
                      <th key={model.key} className={`${TH_NUM} w-[13%]`}>
                        <ModelTag model={model} className="justify-end text-zinc-400" />
                      </th>
                    ))}
                    <th className={`${TH_NUM} w-[11%]`}>{benchmark.name}</th>
                    <th className={`${TH_NUM} w-[11%]`}>{owner.name}</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((round) => {
                    const isOpen = opened === round.weekStart;
                    const best = bestOf(round);
                    const provisional = round.status !== 'settled';

                    return (
                      <Fragment key={round.id}>
                        <tr onClick={() => toggle(round.weekStart)} className="cursor-pointer border-b border-zinc-800/50 transition-colors hover:bg-zinc-800/30">
                          <td className="px-4 py-1.5 whitespace-nowrap">
                            <button type="button" aria-expanded={isOpen} className="rounded text-left outline-none focus-visible:ring-1 focus-visible:ring-zinc-500">
                              <span className="font-semibold text-zinc-100">Semana {round.number}</span>
                              <span className="ml-2 text-xs text-zinc-500">
                                {formatWeekRange(round.firstSession, round.lastSession)}
                                {provisional && ' · provisional'}
                              </span>
                            </button>
                          </td>
                          {models.map((model) => {
                            const value = netOf(round, model);
                            return (
                              <td key={model.key} className="px-1.5 py-1.5">
                                <ResultCell value={value} best={best !== null && value === best} provisional={provisional} />
                              </td>
                            );
                          })}
                          <td className={`px-4 py-1.5 text-right tabular-nums ${toneClass(round.benchmark?.pct)}`}>{percent(round.benchmark?.pct)}</td>
                          <td className={`px-4 py-1.5 text-right tabular-nums ${toneClass(round.owner?.pct)}`}>{percent(round.owner?.pct)}</td>
                          <td className="pr-3">
                            <Caret open={isOpen} />
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="border-b border-zinc-800/50">
                            <td colSpan={models.length + 4} className="p-0">
                              <WeekDetail round={round} models={models} onOpenWeek={onOpenWeek} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  <tr className="border-t border-zinc-700">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="font-semibold text-zinc-100">Acumulado</span>
                      <span className="ml-2 text-xs text-zinc-500">semanas liquidadas</span>
                    </td>
                    {models.map((model) => (
                      <td key={model.key} className={`px-4 py-3 text-right font-semibold tabular-nums ${toneClass(totalOf(model)?.totalPct)}`}>
                        {totalOf(model)?.weeks > 0 ? percent(totalOf(model).totalPct) : '–'}
                      </td>
                    ))}
                    <td className={`px-4 py-3 text-right tabular-nums ${toneClass(benchmark.totalPct)}`}>{benchmark.weeks > 0 ? percent(benchmark.totalPct) : '–'}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${toneClass(owner.totalPct)}`}>{owner.weeks > 0 ? percent(owner.totalPct) : '–'}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Móvil: cada semana, sus cuatro modelos en una rejilla; las referencias, bajo la fecha */}
            <ul className="divide-y divide-zinc-800/60 md:hidden">
              {shown.map((round) => {
                const isOpen = opened === round.weekStart;
                const best = bestOf(round);
                const provisional = round.status !== 'settled';

                return (
                  <li key={round.id}>
                    <button type="button" onClick={() => toggle(round.weekStart)} aria-expanded={isOpen} className="block w-full px-4 py-3 text-left outline-none focus-visible:bg-zinc-800/30">
                      <span className="flex items-center gap-2">
                        <span className="font-semibold text-zinc-100">Semana {round.number}</span>
                        <span className="text-xs text-zinc-500">
                          {formatWeekRange(round.firstSession, round.lastSession)}
                          {provisional && ' · provisional'}
                        </span>
                        <span className="ml-auto">
                          <Caret open={isOpen} />
                        </span>
                      </span>
                      <span className="mt-0.5 flex gap-x-4 text-xs tabular-nums text-zinc-500">
                        <span>
                          {benchmark.name} <span className={toneClass(round.benchmark?.pct)}>{percent(round.benchmark?.pct)}</span>
                        </span>
                        <span>
                          {owner.name} <span className={toneClass(round.owner?.pct)}>{percent(round.owner?.pct)}</span>
                        </span>
                      </span>
                      <span className="mt-2 grid grid-cols-2 gap-1.5 text-sm">
                        {models.map((model) => {
                          const value = netOf(round, model);
                          return (
                            <ResultCell key={model.key} value={value} best={best !== null && value === best} provisional={provisional}>
                              <ModelTag model={model} className="text-xs font-medium text-zinc-200" />
                            </ResultCell>
                          );
                        })}
                      </span>
                    </button>
                    {isOpen && <WeekDetail round={round} models={models} onOpenWeek={onOpenWeek} />}
                  </li>
                );
              })}
              <li className="px-4 py-3">
                <p className="font-semibold text-zinc-100">
                  Acumulado <span className="ml-1 text-xs font-normal text-zinc-500">semanas liquidadas</span>
                </p>
                <p className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-sm tabular-nums">
                  {[...models.map((model) => ({ ...model, ...totalOf(model) })), benchmark, owner].map((standing) => (
                    <span key={standing.key} className="flex items-center justify-between gap-2">
                      <ModelTag model={standing} className="text-xs text-zinc-300" />
                      <span className={toneClass(standing.totalPct)}>{standing.weeks > 0 ? percent(standing.totalPct) : '–'}</span>
                    </span>
                  ))}
                </p>
              </li>
            </ul>
          </div>

          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
            <span>El recuadro marca al mejor modelo de cada semana. Cuanto más intenso el color, mayor la subida o la caída (tope en ±3 %).</span>
            {past.length > WEEKS_SHOWN && (
              <button type="button" onClick={() => setShowAll((all) => !all)} className="text-zinc-400 underline underline-offset-2 hover:text-zinc-200 sm:ml-auto">
                {showAll ? `Ver solo las ${WEEKS_SHOWN} últimas` : `Ver las ${past.length} semanas`}
              </button>
            )}
          </p>
        </>
      )}
    </section>
  );
}
