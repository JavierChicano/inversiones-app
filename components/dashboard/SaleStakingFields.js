'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useCache } from '@/context/CacheContext';
import { formatQuantity } from '@/lib/utils/formatters';
import { notedRewards } from '@/lib/utils/stakingLedger';
import { Choice, brokerTotalHint } from './StakingMovementModal';

const EPSILON = 1e-8;
const coins = (value) => formatQuantity(value, { maximumFractionDigits: 8 });
const round = (value) => Number(value.toFixed(8));

/**
 * Lo que una venta tiene que decir del staking de esa moneda. Sin staking abierto no hay nada que
 * preguntar y `payload` queda en undefined.
 *
 * @param {{ ticker: string, quantity: number, date: string, enabled: boolean }} input
 * @returns {{ payload: object|undefined, fields: import('react').ReactNode }}
 */
export function useSaleStaking({ ticker, quantity, date, enabled }) {
  const { token } = useAuth();
  const { getCachedData, setCachedData } = useCache();
  const [data, setData] = useState(null);
  const [choice, setChoice] = useState(null);
  const [custom, setCustom] = useState('');
  const [brokerTotal, setBrokerTotal] = useState('');
  const [rewardDeclined, setRewardDeclined] = useState(false);

  useEffect(() => {
    if (!enabled || !token || data) return undefined;
    let cancelled = false;
    const load = async () => {
      const cached = getCachedData('staking-hub');
      if (cached) return cached;
      const response = await fetch('/api/staking', { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) return null;
      const json = await response.json();
      setCachedData('staking-hub', json);
      return json;
    };
    // Si falla no se bloquea la venta: el servidor vuelve a comprobarlo todo al guardar
    load().then((result) => !cancelled && setData(result), () => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, token, data, getCachedData, setCachedData]);

  const symbol = ticker.trim().toUpperCase();
  const holding = enabled ? data?.summary.ownedByTicker.find((item) => item.ticker === symbol) : null;
  if (!holding || holding.staked <= 0) return { payload: undefined, fields: null };

  // Con los beneficios totales del bróker la recompensa se sabe y no hay que suponerla
  const usesTotal = brokerTotal !== '';
  const noted = notedRewards(data.stakings, symbol, date);
  const fromTotal = round(Math.max(0, Number(brokerTotal) - noted));

  // Se vende algo más de lo que consta: lo normal es que sea la recompensa sin apuntar
  const missing = round(quantity - holding.quantity);
  const offersReward = !usesTotal && missing > EPSILON && missing <= holding.staked * 0.2;
  const reward = usesTotal ? fromTotal : offersReward && !rewardDeclined ? missing : 0;
  const staked = holding.staked + reward;
  const needsStaking = quantity > holding.available + EPSILON;
  const selected = choice === 'NONE' && needsStaking ? 'SOLD' : choice ?? (needsStaking ? 'SOLD' : 'NONE');
  const sold = round(Math.min(quantity, staked));

  const payload = {
    ...(usesTotal ? { brokerTotal } : { reward }),
    ...(selected === 'NONE' && { withdraw: 'NONE' }),
    ...(selected === 'ALL' && { withdraw: 'ALL' }),
    ...(selected === 'SOLD' && { withdraw: 'AMOUNT', amount: sold }),
    ...(selected === 'CUSTOM' && { withdraw: 'AMOUNT', amount: Number(custom) || 0 }),
  };

  const hint = {
    NONE: 'La venta sale de lo que tienes libre',
    SOLD: `Salen ${coins(sold)} y quedan ${coins(staked - sold)} en staking`,
    ALL: `Salen ${coins(staked)} y se cierra el staking`,
    CUSTOM: 'Escribe cuánto has sacado',
  }[selected];

  const fields = (
    <fieldset className="rounded-lg border border-zinc-800 bg-zinc-950/50 p-3">
      <legend className="px-1 text-sm text-zinc-400">¿Cuánto has sacado del staking?</legend>
      <p className="mb-3 text-xs text-zinc-500">
        {coins(holding.staked)} {symbol} en staking · {coins(holding.available)} libres
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Choice active={selected === 'NONE'} disabled={needsStaking} onClick={() => setChoice('NONE')}>Nada</Choice>
        <Choice active={selected === 'SOLD'} disabled={quantity <= 0} onClick={() => setChoice('SOLD')}>Lo que vendo</Choice>
        <Choice active={selected === 'ALL'} onClick={() => setChoice('ALL')}>Todo</Choice>
        <Choice active={selected === 'CUSTOM'} onClick={() => setChoice('CUSTOM')}>Otra cantidad</Choice>
      </div>
      {selected === 'CUSTOM' && (
        <input
          type="number"
          step="any"
          min="0"
          required
          aria-label="Cantidad sacada del staking"
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
          placeholder="0.00"
          className="mt-3 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-primary"
        />
      )}
      <p className="mt-2 text-xs text-zinc-500">{hint}</p>
      <label className="mt-3 block">
        <span className="mb-2 block text-sm text-zinc-400">Beneficios totales que marca el bróker ({symbol}, opcional)</span>
        <input
          type="number"
          step="any"
          min="0"
          value={brokerTotal}
          onChange={(event) => setBrokerTotal(event.target.value)}
          placeholder="0.00"
          className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-primary"
        />
        <span className="mt-1.5 block min-h-8 text-xs text-zinc-500">{brokerTotalHint(Number(brokerTotal), noted, symbol)}</span>
      </label>
      {offersReward && (
        <label className="mt-3 flex items-start gap-2 text-sm text-amber-200">
          <input type="checkbox" className="mt-1" checked={!rewardDeclined} onChange={(event) => setRewardDeclined(!event.target.checked)} />
          <span>Vendes {coins(missing)} más de lo que consta. Apuntarlo como recompensa del staking.</span>
        </label>
      )}
    </fieldset>
  );

  return { payload, fields };
}
