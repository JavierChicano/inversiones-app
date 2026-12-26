'use client';

import { useState } from 'react';
import { CloseIcon } from '@/components/icons';
import { formatQuantity } from '@/lib/utils/formatters';
import { todayInputValue } from '@/lib/hooks/formHelpers';
import { useBackdropClose } from '@/lib/hooks/useBackdropClose';
import { notedRewards } from '@/lib/utils/stakingLedger';
import FormError from './FormError';

const INPUT = 'w-full rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-primary';
const TITLES = {
  STAKE: ['Poner en staking', 'Editar alta'],
  UNSTAKE: ['Retirar del staking', 'Editar retirada'],
  REWARD: ['Apuntar recompensa', 'Editar recompensa'],
};
const REWARD_MODES = [
  { value: 'total', label: 'Total histórico' },
  { value: 'amount', label: 'Lo recibido' },
  { value: 'none', label: 'No hubo' },
];
const coins = (value) => formatQuantity(value, { maximumFractionDigits: 8 });

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm text-zinc-400">{label}</span>
      {children}
      {/* Alto fijo: el texto cambia al escribir y no debe mover el formulario */}
      {hint !== undefined && <span className="mt-1.5 block min-h-8 text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

/** Cuenta a la vista de cómo sale la recompensa a partir de los beneficios totales del bróker */
export function brokerTotalHint(total, noted, ticker) {
  if (!(total > 0)) return `Se restan los ${coins(noted)} ${ticker} ya apuntados`;
  const received = Number((total - noted).toFixed(8));
  if (received < 0) return `Tiene que llegar al menos a los ${coins(noted)} ya apuntados`;
  if (received === 0) return `Ya está todo apuntado: ${coins(noted)} ${ticker}`;
  return `${coins(total)} − ${coins(noted)} ya apuntados = ${coins(received)} ${ticker} de recompensa`;
}

function initialForm(type, movement, holdings, staking, isLatest) {
  const ticker = staking?.assetTicker ?? (holdings.length === 1 ? holdings[0].ticker : '');
  return {
    ticker,
    amount: movement ? String(Math.abs(movement.quantity)) : '',
    all: movement ? movement.all : type === 'UNSTAKE',
    brokerTotal: '',
    // El total de hoy incluye lo posterior: para un staking antiguo no sirve
    mode: !movement ? (isLatest ? 'total' : 'amount') : movement.quantity === 0 ? 'none' : 'amount',
    apy: movement?.apy ?? staking?.apy ?? '',
    lockDays: movement?.lockDays ?? staking?.lockDays ?? 0,
    withdrawnDate: '',
    date: (movement?.date ?? (isLatest ? null : staking?.endDate))?.slice(0, 10) ?? todayInputValue(),
  };
}

/**
 * Formulario de un movimiento de staking: alta, retirada o recompensa; nuevo o corregido.
 * Se monta al abrirse, así empieza siempre limpio.
 *
 * @param {{
 *   type: 'STAKE'|'UNSTAKE'|'REWARD', staking?: object, movement?: object, stakings: Array,
 *   holdings: Array, onClose: () => void, onSubmit: (payload: object) => Promise<void>
 * }} props - `movement` solo al corregir; `staking`, el staking al que pertenece
 */
export default function StakingMovementModal({ type, staking, movement, stakings, holdings, onClose, onSubmit }) {
  const [form, setForm] = useState(() => {
    const isLatest = !stakings.some((item) => item.assetTicker === staking?.assetTicker && item.startDate > staking.startDate);
    return initialForm(type, movement, holdings, staking, isLatest);
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const backdropProps = useBackdropClose(() => !saving && onClose());
  const set = (name) => (event) => setForm((previous) => ({ ...previous, [name]: event.target.value }));

  const { ticker } = form;
  const amount = Number(form.amount) || 0;
  const holding = holdings.find((item) => item.ticker === ticker);
  const own = movement ? Math.abs(movement.quantity) : 0;
  const open = type === 'STAKE' && !movement ? stakings.find((item) => item.assetTicker === ticker && item.isOpen) : null;

  // Hasta la fecha elegida, sin contar la que se está corrigiendo: igual que en el servidor
  const noted = notedRewards(stakings, ticker, form.date, movement?.id);
  const brokerTotal = Number(form.brokerTotal) || 0;
  const withdrawnReward = type === 'UNSTAKE' && !movement ? Math.max(0, brokerTotal - noted) : 0;

  const chooseTicker = (event) => {
    const next = event.target.value;
    const current = stakings.find((item) => item.assetTicker === next && item.isOpen);
    setForm((previous) => ({ ...previous, ticker: next, amount: '', apy: current?.apy ?? '', lockDays: current?.lockDays ?? 0 }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    // Si el día no cambia se conserva la hora que tuviera
    const date = movement?.date.slice(0, 10) === form.date ? movement.date : form.date;
    const payload = {
      STAKE: { amountStaked: amount, manualApy: Number(form.apy), lockPeriodDays: Number(form.lockDays) || 0, startDate: date, withdrawnDate: form.withdrawnDate },
      UNSTAKE: { all: form.all, ...(!form.all && { amount }), ...(!movement && { brokerTotal: form.brokerTotal }), date },
      REWARD: { date, ...(form.mode === 'none' ? { none: true } : form.mode === 'total' ? { brokerTotal: amount } : { amount }) },
    }[type];
    try {
      await onSubmit({ type, assetTicker: ticker, ...payload });
      onClose();
    } catch (submitError) {
      setError(submitError instanceof TypeError ? 'No se pudo conectar con el servidor. Inténtalo de nuevo.' : submitError.message);
      setSaving(false);
    }
  };

  const amountInput = (props) => (
    <input type="number" step="any" min="0" required value={form.amount} onChange={set('amount')} placeholder="0.00" className={INPUT} {...props} />
  );

  const available = holding ? holding.available + (type === 'STAKE' ? own : 0) : 0;
  const title = TITLES[type][movement ? 1 : 0];

  return (
    <div className="fixed inset-0 z-50 m-0 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" {...backdropProps}>
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900 p-6">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-bold text-white">
            {title}
            {staking && <span className="font-normal text-zinc-500"> · {staking.assetTicker}</span>}
          </h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="text-zinc-400 transition-colors hover:text-white">
            <CloseIcon className="h-6 w-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {type === 'STAKE' && (
            <>
              {!movement && (
                <Field label="Moneda">
                  <select value={ticker} onChange={chooseTicker} required className={INPUT}>
                    <option value="">Elige una de tu cartera</option>
                    {holdings.map((item) => (
                      <option key={item.ticker} value={item.ticker}>{item.ticker} · {coins(item.available)} libres</option>
                    ))}
                  </select>
                </Field>
              )}
              <Field
                label="Cantidad"
                hint={
                  open
                    ? `Se suma a tu staking de ${ticker}: ${coins(open.amount)} → ${coins(open.amount + amount)}`
                    : ticker && !movement ? `Abre un staking nuevo de ${ticker}` : ''
                }
              >
                <span className="flex gap-2">
                  {amountInput()}
                  <button
                    type="button"
                    disabled={available <= 0}
                    onClick={() => setForm((previous) => ({ ...previous, amount: String(Number(available.toFixed(8))) }))}
                    className="btn-secondary shrink-0 disabled:opacity-50"
                  >
                    Todo
                  </button>
                </span>
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="APY aproximado (%)">
                  <input type="number" step="any" min="0" required value={form.apy} onChange={set('apy')} placeholder="5.5" className={INPUT} />
                </Field>
                <Field label="Días para retirar">
                  <input type="number" step="1" min="0" value={form.lockDays} onChange={set('lockDays')} className={INPUT} />
                </Field>
              </div>
            </>
          )}

          {type === 'UNSTAKE' && (
            <>
              <div className="flex gap-2" role="group" aria-label="Cuánto retiras">
                {[[true, 'Todo'], [false, 'Una parte']].map(([value, label]) => (
                  <Choice key={label} active={form.all === value} onClick={() => setForm((previous) => ({ ...previous, all: value }))}>{label}</Choice>
                ))}
              </div>
              <Field label="Cantidad" hint={form.all ? 'Todo lo que hubiera en esa fecha, con sus recompensas' : staking.isOpen ? `En staking: ${coins(staking.amount)} ${ticker}` : ''}>
                {amountInput(form.all ? { disabled: true, value: movement?.all ? own : Number((staking.amount + withdrawnReward).toFixed(8)) } : {})}
              </Field>
              {!movement && (
                <Field label={`Beneficios totales que marca el bróker (${ticker}, opcional)`} hint={brokerTotalHint(brokerTotal, noted, ticker)}>
                  <input type="number" step="any" min="0" value={form.brokerTotal} onChange={set('brokerTotal')} placeholder="0.00" className={INPUT} />
                </Field>
              )}
              <p className="text-xs text-zinc-500">Si la retirada es para vender, apunta la venta en Transacciones: te preguntará cuánto has sacado.</p>
            </>
          )}

          {type === 'REWARD' && (
            <>
              <div className="flex gap-2" role="group" aria-label="Cómo la apuntas">
                {REWARD_MODES.map(({ value, label }) => (
                  <Choice key={value} active={form.mode === value} onClick={() => setForm((previous) => ({ ...previous, mode: value }))}>{label}</Choice>
                ))}
              </div>
              <Field
                label={form.mode === 'total' ? `Beneficios totales que marca el bróker (${ticker})` : `Cantidad recibida (${ticker})`}
                hint={
                  form.mode === 'total'
                    ? brokerTotalHint(amount, noted, ticker)
                    : form.mode === 'none' ? 'El staking deja de pedir la recompensa' : 'Solo lo de esta vez'
                }
              >
                {amountInput(form.mode === 'none' ? { disabled: true, value: '0' } : {})}
              </Field>
            </>
          )}

          <Field label="Fecha">
            <input type="date" value={form.date} max={todayInputValue()} onChange={set('date')} required className={INPUT} />
          </Field>
          {type === 'STAKE' && !movement && (
            <Field label="Ya lo retiré todo el (opcional)">
              <input type="date" value={form.withdrawnDate} min={form.date} max={todayInputValue()} onChange={set('withdrawnDate')} className={INPUT} />
            </Field>
          )}

          <FormError message={error} />

          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} disabled={saving} className="btn-secondary flex-1">Cancelar</button>
            <button type="submit" disabled={saving} className="btn-primary flex-1">{saving ? 'Guardando...' : 'Guardar'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function Choice({ active, onClick, disabled, children }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`flex-1 rounded-lg border px-2 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? 'border-cyan-500 bg-cyan-500/15 text-cyan-300' : 'border-zinc-700 bg-zinc-800 text-zinc-400 hover:text-zinc-200'
      }`}
    >
      {children}
    </button>
  );
}
