'use client';

import { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { readApiError } from '@/lib/hooks/formHelpers';
import { useMainCurrency } from '@/lib/hooks/useMainCurrency';
import { MAIN_CURRENCIES } from '@/lib/validation/preferences';

const LABELS = { EUR: 'Euros', USD: 'Dólares' };

/**
 * Moneda principal del panel (EUR | USD): la de la cartera y los resultados en Vista General,
 * Apalancar, Análisis y el resumen del Perfil. Lo que tiene moneda propia no cambia: precios de los
 * activos, operaciones y staking en dólares; divisas y aportaciones en euros.
 * Se guarda al pulsar (PATCH /api/profile/preferences) y la sesión se actualiza con la respuesta.
 */
export default function CurrencyPreference() {
  const { token, updateUser } = useAuth();
  const { currency: saved } = useMainCurrency();
  const [draft, setDraft] = useState(null); // elección enviada y aún sin confirmar
  const [status, setStatus] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
  const [error, setError] = useState('');

  const current = draft ?? saved;

  const choose = async (next) => {
    if (next === current || status === 'saving') return;
    setDraft(next);
    setStatus('saving');
    setError('');

    try {
      const response = await fetch('/api/profile/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ currencyPreference: next }),
      });

      if (!response.ok) {
        setError(await readApiError(response, 'No se pudo guardar la moneda principal'));
        setStatus('error');
      } else {
        updateUser((await response.json()).user);
        setStatus('saved');
      }
    } catch {
      setError('No se pudo conectar con el servidor. La moneda no se ha cambiado.');
      setStatus('error');
    }

    // Con error se vuelve a la guardada; con éxito, la sesión ya trae la nueva
    setDraft(null);
  };

  return (
    <div className="min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-white">Moneda principal</h3>
          <p className="mt-1 text-xs text-zinc-500">Cartera y resultados. Los precios siguen en su moneda.</p>
        </div>

        <div className="flex shrink-0 items-center gap-3 max-sm:flex-row-reverse max-sm:justify-end">
          <span className="w-16 text-right text-xs" aria-live="polite">
            {status === 'saving' && <span className="text-zinc-500">Guardando…</span>}
            {status === 'saved' && <span className="text-emerald-400">Guardado</span>}
          </span>

          <div role="radiogroup" aria-label="Moneda principal" className="inline-flex rounded-full border border-zinc-700/80 p-0.5">
            {MAIN_CURRENCIES.map((code) => {
              const isSelected = code === current;
              return (
                <button
                  key={code}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  title={LABELS[code]}
                  onClick={() => choose(code)}
                  disabled={status === 'saving'}
                  className={`rounded-full border px-3 py-1 font-mono text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-300 disabled:cursor-wait ${
                    isSelected ? 'sky-selected' : 'border-transparent text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {code}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {error && (
        <p className="mt-3 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-2 text-sm text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
