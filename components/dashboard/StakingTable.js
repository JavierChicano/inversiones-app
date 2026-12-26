'use client';

import { Fragment, useState } from 'react';
import Amount from '../Amount';
import { formatDate, formatPercent, formatQuantity, formatSignedQuantity, formatUsd } from '@/lib/utils/formatters';
import RowMenu from './RowMenu';
import { BODY_ROW, CARD_ITEM, CARD_LIST, HEAD_ROW, TD_NUM, TD_TEXT, TH_NUM, TH_TEXT } from './tableStyles';

const DATE = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };
const day = (value) => formatDate(value, DATE);
const coins = (value) => formatQuantity(value, { maximumFractionDigits: 8 });

/** Qué fue el movimiento, en llano */
function movementLabel(movement) {
  if (movement.type === 'STAKE') return { text: 'Alta', detail: movement.apy > 0 ? `APY estimado ${formatPercent(movement.apy)}` : 'sin APY estimado' };
  if (movement.type === 'REWARD') {
    if (movement.quantity === 0) return { text: 'Sin recompensa', detail: 'marcado a mano' };
    return { text: 'Recompensa', detail: movement.balance === null ? 'llegó después de retirar' : 'se queda en staking' };
  }
  return {
    text: movement.all ? 'Retirada de todo' : 'Retirada',
    detail: movement.saleQuantity ? `para vender ${coins(movement.saleQuantity)}` : 'sin venta',
  };
}

function Period({ staking }) {
  return (
    <>
      <div className="whitespace-nowrap text-zinc-200">
        {staking.isOpen ? `Desde el ${day(staking.startDate)}` : `${day(staking.startDate)} – ${day(staking.endDate)}`}
      </div>
      <div className="mt-0.5 text-xs text-zinc-500">
        {staking.stakeCount === 1 ? '1 alta' : `${staking.stakeCount} altas`}
        {staking.isOpen && staking.lockDays > 0 && ` · ${staking.lockDays} días para retirar`}
      </div>
    </>
  );
}

/** Lo que se puso, y debajo lo que hay ahora o, si fue variando, cuánto hubo de media */
function Staked({ staking }) {
  const varied = staking.movements.filter((movement) => movement.type !== 'REWARD').length > 2;
  return (
    <>
      <Amount as="div" className="text-white">{coins(staking.stakedIn)}</Amount>
      <div className="mt-0.5 text-xs text-zinc-500">
        {staking.isOpen && <Amount>ahora {coins(staking.amount)}</Amount>}
        {!staking.isOpen && varied && <Amount>de media {formatQuantity(staking.averageAmount, { maximumFractionDigits: 2 })}</Amount>}
      </div>
    </>
  );
}

function Rewards({ staking, onReward }) {
  if (staking.rewards > 0) {
    return (
      <>
        <Amount as="div" className="text-emerald-300">{formatSignedQuantity(staking.rewards, { maximumFractionDigits: 8 })}</Amount>
        <Amount as="div" className="mt-0.5 text-xs text-zinc-500">{formatUsd(staking.rewards * staking.currentPrice)}</Amount>
      </>
    );
  }
  if (!staking.isOpen && !staking.rewardPending) return <span className="text-zinc-500">No hubo</span>;
  return (
    <button type="button" onClick={() => onReward(staking)} className="text-amber-300 underline decoration-dotted underline-offset-4 hover:text-amber-200">
      Por apuntar
    </button>
  );
}

function Movements({ staking, onEdit, onDelete }) {
  return (
    <ul className="divide-y divide-zinc-800/60">
      {[...staking.movements].reverse().map((movement) => {
        const { text, detail } = movementLabel(movement);
        const tone = movement.type === 'REWARD' ? 'text-emerald-300' : 'text-zinc-200';
        return (
          <li key={movement.id} className="grid grid-cols-[minmax(0,1fr)_auto_2rem] items-center gap-x-3 py-2.5 text-sm md:grid-cols-[7.5rem_minmax(0,1fr)_11rem_13rem_2rem]">
            <span className="hidden whitespace-nowrap text-zinc-400 md:block">{day(movement.date)}</span>
            <span className="min-w-0">
              <span className={tone}>{text}</span>
              <span className="block text-xs text-zinc-500 md:ml-2 md:inline">
                <span className="md:hidden">{day(movement.date)} · </span>
                {detail}
              </span>
            </span>
            <span className={`text-right tabular-nums ${tone}`}>
              <Amount>{formatSignedQuantity(movement.quantity, { maximumFractionDigits: 8 })}</Amount>
              <span className="block text-xs text-zinc-500 md:hidden">
                {movement.balance !== null && <Amount>quedan {coins(movement.balance)}</Amount>}
              </span>
            </span>
            <span className="hidden text-right text-xs tabular-nums text-zinc-500 md:block">
              {movement.balance !== null && <Amount>quedan {coins(movement.balance)}</Amount>}
            </span>
            <RowMenu
              label={`Acciones de ${text.toLowerCase()} del ${day(movement.date)}`}
              actions={{ edit: () => onEdit(staking, movement), delete: () => onDelete(staking, movement) }}
            />
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Un staking por fila, con todas sus altas, retiradas y recompensas dentro. El abierto va primero.
 */
export default function StakingTable({ stakings, onReward, onUnstake, onEdit, onDelete }) {
  // El abierto empieza desplegado: es del que se mira el detalle
  const [toggled, setToggled] = useState({});
  const isExpanded = (staking) => toggled[staking.id] ?? staking.isOpen;
  const toggle = (staking) => setToggled((previous) => ({ ...previous, [staking.id]: !isExpanded(staking) }));

  if (stakings.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-700 bg-zinc-900/30 p-10 text-center">
        <h3 className="text-lg font-semibold text-white">Todavía no tienes nada en staking</h3>
        <p className="mt-2 text-sm text-zinc-400">Usa «Poner en staking» para apuntar la primera alta. Las siguientes de esa moneda se sumarán a ella.</p>
      </div>
    );
  }

  const renderToggle = (staking) => (
    <button
      type="button"
      onClick={() => toggle(staking)}
      aria-expanded={isExpanded(staking)}
      aria-label={`${isExpanded(staking) ? 'Ocultar' : 'Ver'} movimientos de ${staking.assetTicker} desde el ${day(staking.startDate)}`}
      className="flex items-center gap-2 text-left font-semibold text-white"
    >
      <svg className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform ${isExpanded(staking) ? 'rotate-90' : ''}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path d="M7 5l6 5-6 5V5z" />
      </svg>
      {staking.assetTicker}
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${staking.isOpen ? 'bg-cyan-500/15 text-cyan-300' : 'bg-zinc-800 text-zinc-400'}`}>
        {staking.isOpen ? 'Abierto' : 'Cerrado'}
      </span>
    </button>
  );

  const renderActions = (staking) => (
    <div className="flex justify-end gap-2">
      <button type="button" onClick={() => onReward(staking)} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white">
        Recompensa
      </button>
      {staking.isOpen && (
        <button type="button" onClick={() => onUnstake(staking)} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white">
          Retirar
        </button>
      )}
    </div>
  );

  const realApy = (staking) => (staking.realApy === null ? '—' : formatPercent(staking.realApy));
  const movements = (staking) => <Movements staking={staking} onEdit={onEdit} onDelete={onDelete} />;

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/50">
      <ul className={`${CARD_LIST} p-4`}>
        {stakings.map((staking) => (
          <li key={staking.id} className={`${CARD_ITEM} space-y-3`}>
            {renderToggle(staking)}
            <div className="text-sm"><Period staking={staking} /></div>
            <dl className="grid grid-cols-2 gap-x-2 gap-y-3 text-sm tabular-nums">
              <div><dt className="text-xs text-zinc-500">Puesto en staking</dt><dd><Staked staking={staking} /></dd></div>
              <div><dt className="text-xs text-zinc-500">Recompensa</dt><dd><Rewards staking={staking} onReward={onReward} /></dd></div>
              <div><dt className="text-xs text-zinc-500">APY estimado</dt><dd className="text-zinc-200">{staking.apy > 0 ? formatPercent(staking.apy) : '—'}</dd></div>
              <div><dt className="text-xs text-zinc-500">APY real</dt><dd className="font-semibold text-white">{realApy(staking)}</dd></div>
            </dl>
            {renderActions(staking)}
            {isExpanded(staking) && <div className="border-t border-zinc-800 pt-1">{movements(staking)}</div>}
          </li>
        ))}
      </ul>

      <div className="relative hidden overflow-x-auto md:block">
        <table className="min-w-full text-sm">
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH_TEXT}>Moneda</th>
              <th className={TH_TEXT}>Periodo</th>
              <th className={TH_NUM}>Puesto en staking</th>
              <th className={TH_NUM}>APY estimado</th>
              <th className={TH_NUM}>Recompensa</th>
              <th className={TH_NUM}>APY real</th>
              <th className={TH_NUM}><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {stakings.map((staking) => (
              <Fragment key={staking.id}>
                <tr className={BODY_ROW}>
                  <td className={`${TD_TEXT} py-3.5`}>{renderToggle(staking)}</td>
                  <td className={`${TD_TEXT} py-3.5`}><Period staking={staking} /></td>
                  <td className={`${TD_NUM} py-3.5`}><Staked staking={staking} /></td>
                  <td className={`${TD_NUM} py-3.5 text-zinc-300`}>{staking.apy > 0 ? formatPercent(staking.apy) : '—'}</td>
                  <td className={`${TD_NUM} py-3.5`}><Rewards staking={staking} onReward={onReward} /></td>
                  <td className={`${TD_NUM} py-3.5 font-semibold text-white`}>{realApy(staking)}</td>
                  <td className={`${TD_NUM} py-3.5`}>{renderActions(staking)}</td>
                </tr>
                {isExpanded(staking) && (
                  <tr className="border-b border-zinc-800/50 bg-zinc-950/40">
                    <td colSpan={7} className="px-4 py-1 pl-10">{movements(staking)}</td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
