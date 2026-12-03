'use client';

import { useMemo, useState } from 'react';
import { CloseIcon } from '@/components/icons';
import { formatCoin as formatCoinShared } from '@/lib/utils/formatters';
import FormError from './FormError';

const formatCoin = (value) => formatCoinShared(value, { maximumFractionDigits: 6 });

function formatPercentage(value) {
  return `${(Number(value) || 0).toFixed(2)}%`;
}

function principalOf(position) {
  return Number((Number(position?.amountStaked) || 0).toFixed(8));
}

/**
 * Se monta al abrirse y con `key` por posición (ver app/dashboard/staking/page.js): el importe
 * inicial sale de la posición y no hace falta sincronizarlo con un efecto.
 */
export default function UnstakeStakingModal({ isOpen, onClose, onSubmit, position }) {
  const [amountToUnstake, setAmountToUnstake] = useState(() => {
    const principal = principalOf(position);
    return principal > 0 ? principal.toFixed(8) : '';
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const maxAmount = principalOf(position);
  const currentAmount = Number(amountToUnstake || 0);
  const exceedsPrincipal = currentAmount > maxAmount;

  // Recompensa devengada hasta ahora (pendiente + devengo desde el último cambio). La calcula
  // el servidor con la misma fórmula que usa al cerrar; si no viniera, se muestra la pendiente.
  const pendingReward = Number(position?.pendingRewardAmount || 0);
  const accruedReward = Number(position?.accruedReward ?? pendingReward) || 0;

  const estimatedDays = useMemo(() => {
    if (!position) return 0;

    const startDate = new Date(position.startDate);
    return Math.max(1, Math.floor((Date.now() - startDate.getTime()) / (1000 * 60 * 60 * 24)));
  }, [position]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!position || currentAmount <= 0 || exceedsPrincipal) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmit({
        amountToUnstake: Number(amountToUnstake),
      });
      setAmountToUnstake('');
      onClose();
    } catch (error) {
      console.error('Error retirando staking:', error);
      setSubmitError(error.message || 'No fue posible retirar el staking');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen || !position) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div>
            <h3 className="text-lg font-semibold text-white">Retirar staking</h3>
            <p className="text-sm text-zinc-400">
              Indica cuánto principal quieres retirar (como máximo, todo el principal). Las recompensas no se
              introducen a mano: se cobran solas al retirar el principal completo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 transition-colors hover:text-white"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 text-sm text-zinc-300">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wide text-zinc-500">Posición</p>
                <p className="mt-1 font-semibold text-white">{position.assetTicker}</p>
              </div>
              <div className="text-right">
                <p className="text-xs uppercase tracking-wide text-zinc-500">Principal</p>
                <p className="mt-1 font-semibold text-cyan-300">
                  {formatCoin(maxAmount)} {position.assetTicker}
                </p>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs text-zinc-400">
              <div>
                <span className="text-zinc-500">APY actual:</span>{' '}
                <span className="text-emerald-300">{formatPercentage(position.manualApy)}</span>
              </div>
              <div>
                <span className="text-zinc-500">Días en staking:</span>{' '}
                <span className="text-zinc-300">{estimatedDays} días</span>
              </div>
            </div>
            <div className="mt-3 rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-3 text-xs text-zinc-300">
              <div className="flex items-center justify-between">
                <span className="text-zinc-500">Recompensa acumulada hasta hoy</span>
                <span className="font-semibold text-emerald-300">
                  {formatCoin(accruedReward)} {position.assetTicker}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-zinc-500">Total estimado si cierras la posición</span>
                <span className="font-semibold text-white">
                  {formatCoin(maxAmount + accruedReward)} {position.assetTicker}
                </span>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium text-zinc-400">
              Cantidad de principal a retirar <span className="text-red-400">*</span>
            </label>
            <input
              type="number"
              step="any"
              min="0"
              max={maxAmount}
              value={amountToUnstake}
              onChange={(event) => setAmountToUnstake(event.target.value)}
              required
              placeholder="0.00"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-cyan-500 focus:outline-none"
            />
            {exceedsPrincipal ? (
              <p className="mt-2 text-xs text-red-300">
                No puedes retirar más que el principal ({formatCoin(maxAmount)} {position.assetTicker}).
              </p>
            ) : (
              <p className="mt-2 text-xs text-zinc-500">
                Si retiras todo el principal, además se liberan y cobran las recompensas pendientes.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 text-sm">
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-500">Recompensa estimada al cerrar</p>
              <p className="mt-1 font-semibold text-white">
                {formatCoin(accruedReward)} {position.assetTicker}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-500">APY real estimado</p>
              <p className="mt-1 font-semibold text-white">
                {position.manualApy ? formatPercentage(position.manualApy) : '0.00%'}
              </p>
            </div>
          </div>

          <FormError message={submitError} />

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 transition-colors hover:border-zinc-600 hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || currentAmount <= 0 || exceedsPrincipal}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Procesando...' : 'Retirar staking'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
