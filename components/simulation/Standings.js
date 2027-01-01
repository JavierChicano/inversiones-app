import { BODY_ROW, CARD_ITEM, CARD_LIST, HEAD_ROW, TD_NUM, TD_TEXT, TH_NUM, TH_TEXT } from '@/components/dashboard/tableStyles';
import { formatPercent, formatSignedPercent, formatUsd } from '@/lib/utils/formatters';
import { ModelName } from './CurrentRound';
import { CARD, formatFees, formatPoints, toneClass } from './simulationText';

/** Semanas a partir de las cuales el resultado empieza a decir algo más que la suerte */
const MEANINGFUL_WEEKS = 12;

const hasWeeks = (standing) => standing.weeks > 0;

/** Ventaja de un participante sobre una referencia, en puntos de rentabilidad total; null si no se puede comparar */
function ahead(standing, reference) {
  return hasWeeks(standing) && reference && hasWeeks(reference) ? standing.totalPct - reference.totalPct : null;
}

function Ahead({ value }) {
  return <td className={`${TD_NUM} py-3 ${toneClass(value)}`}>{value === null ? '–' : formatPoints(value)}</td>;
}

function StandingRow({ standing, benchmark, owner, isReference = false }) {
  const { live } = standing;

  return (
    <tr className={BODY_ROW}>
      <td className={`${TD_TEXT} py-3`}>
        <ModelName model={standing} className={isReference ? 'font-normal text-zinc-300' : ''} />
      </td>
      <td className={`${TD_NUM} py-3 font-semibold text-zinc-100`}>{formatUsd(standing.capital)}</td>
      <td className={`${TD_NUM} py-3 font-semibold ${toneClass(standing.totalPct)}`}>{formatSignedPercent(standing.totalPct)}</td>
      <Ahead value={standing.key === benchmark.key ? null : ahead(standing, benchmark)} />
      <Ahead value={standing.key === owner.key ? null : ahead(standing, owner)} />
      <td className={`${TD_NUM} py-3 text-zinc-300`}>{isReference || !hasWeeks(standing) ? '–' : formatFees(standing.feesPct)}</td>
      <Ahead value={isReference ? null : (standing.ordersPct ?? null)} />
      <td className={`${TD_NUM} py-3 text-zinc-300`}>{standing.weeks === 0 ? '–' : `${standing.greenWeeks} de ${standing.weeks}`}</td>
      <td className={`${TD_NUM} py-3 text-zinc-300`}>
        {isReference || standing.betsTotal === 0 ? '–' : `${standing.betsWon} de ${standing.betsTotal}`}
      </td>
      <td className={`${TD_NUM} py-3 ${toneClass(live?.netPct)}`}>{live ? formatSignedPercent(live.netPct) : '–'}</td>
    </tr>
  );
}

/**
 * Clasificación: capital de cada modelo con sus semanas liquidadas, comparado entre ellos, con el
 * índice y con la cartera real de quien lleva la simulación.
 */
export default function Standings({ state }) {
  const { standings, benchmark, rules } = state;
  // Las dos referencias están siempre, como los modelos: antes de la primera semana, con el capital inicial
  const { owner } = state;
  const references = [benchmark, owner];
  const settledWeeks = state.rounds.filter((round) => round.status === 'settled').length;

  return (
    <section aria-label="Clasificación" className={CARD}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 pt-4 pb-2">
        <h2 className="text-lg font-semibold text-zinc-100">Clasificación</h2>
        <p className="text-sm text-zinc-400">
          {formatUsd(rules.initialCapital, { decimals: 0 })} iniciales por participante ·{' '}
          {settledWeeks === 1 ? '1 semana liquidada' : `${settledWeeks} semanas liquidadas`}
        </p>
      </header>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH_TEXT}>Participante</th>
              <th className={TH_NUM}>Capital</th>
              <th className={TH_NUM}>Total</th>
              <th className={TH_NUM}>Frente al {benchmark.name}</th>
              <th className={TH_NUM}>Frente a ti</th>
              <th className={TH_NUM}>Comisiones</th>
              <th className={TH_NUM}>Órdenes</th>
              <th className={TH_NUM}>Semanas en verde</th>
              <th className={TH_NUM}>Apuestas ganadas</th>
              <th className={TH_NUM}>Semana en curso</th>
            </tr>
          </thead>
          <tbody>
            {standings.map((standing) => (
              <StandingRow key={standing.key} standing={standing} benchmark={benchmark} owner={owner} />
            ))}
            {references.map((standing) => (
              <StandingRow key={standing.key} standing={standing} benchmark={benchmark} owner={owner} isReference />
            ))}
          </tbody>
        </table>
      </div>

      <ul className={`${CARD_LIST} px-4 pt-2`}>
        {[...standings, ...references].map((standing) => {
          const isReference = references.includes(standing);
          const versusIndex = isReference ? null : ahead(standing, benchmark);
          const versusOwner = isReference ? null : ahead(standing, owner);

          return (
            <li key={standing.key} className={CARD_ITEM}>
              <div className="flex items-center gap-3">
                <ModelName model={standing} className={isReference ? 'font-normal text-zinc-300' : ''} />
                <span className="ml-auto font-semibold tabular-nums text-zinc-100">{formatUsd(standing.capital)}</span>
              </div>
              <p className="mt-0.5 flex gap-3 text-xs tabular-nums text-zinc-500">
                <span>{standing.weeks === 0 ? 'Sin semanas liquidadas' : `${standing.greenWeeks} de ${standing.weeks} semanas en verde`}</span>
                <span className={`ml-auto font-semibold ${toneClass(standing.totalPct)}`}>{formatSignedPercent(standing.totalPct)}</span>
              </p>
              {(versusIndex !== null || versusOwner !== null) && (
                <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs tabular-nums text-zinc-500">
                  {versusIndex !== null && (
                    <span>
                      Frente al {benchmark.name} <span className={toneClass(versusIndex)}>{formatPoints(versusIndex)}</span>
                    </span>
                  )}
                  {versusOwner !== null && (
                    <span className="ml-auto">
                      Frente a ti <span className={toneClass(versusOwner)}>{formatPoints(versusOwner)}</span>
                    </span>
                  )}
                </p>
              )}
              {!isReference && hasWeeks(standing) && (
                <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs tabular-nums text-zinc-500">
                  <span>
                    Comisiones <span className="text-zinc-300">{formatFees(standing.feesPct)}</span>
                  </span>
                  {standing.ordersPct === null ? (
                    <span className="ml-auto">Sin órdenes</span>
                  ) : (
                    <span className="ml-auto">
                      Órdenes <span className={toneClass(standing.ordersPct)}>{formatPoints(standing.ordersPct)}</span>
                    </span>
                  )}
                </p>
              )}
              {standing.live && (
                <p className="mt-0.5 flex gap-3 text-xs tabular-nums text-zinc-500">
                  <span>Semana en curso</span>
                  <span className={`ml-auto ${toneClass(standing.live.netPct)}`}>{formatSignedPercent(standing.live.netPct)}</span>
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <p className="px-4 py-3 text-xs text-zinc-500">
        Resultados después de comisiones ({formatPercent(rules.commissionRate * 100)} por cada compra y cada venta; lo que un modelo
        mantiene de una semana a otra no paga) y con los dividendos contados. Lo que sigue abierto se valora a su último cierre: la
        venta se paga cuando se vende. «Comisiones» es lo pagado hasta hoy y «Órdenes», lo que sus precios de entrada, stops y
        objetivos han sumado o restado frente a jugar las mismas apuestas sin ninguna orden; las dos, en puntos sobre el capital
        inicial. El {benchmark.name} es como un participante que nunca vende, sin comisiones.{' '}
        «{owner.name}» es el rendimiento de tu cartera de contado en esas mismas semanas, sin contar lo que aportas o retiras, aplicado
        a {formatUsd(rules.initialCapital, { decimals: 0 })} para poder compararlo. «Frente a» es la diferencia de rentabilidad total, en
        puntos.
        {settledWeeks < MEANINGFUL_WEEKS && ` Con menos de ${MEANINGFUL_WEEKS} semanas, las diferencias son sobre todo suerte.`}
      </p>
    </section>
  );
}
