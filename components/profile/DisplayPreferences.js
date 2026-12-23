'use client';

import CurrencyPreference from './CurrencyPreference';
import MarketPreferences from './MarketPreferences';

/**
 * Preferencias de visualización del Perfil en una sola fila: los mercados de la barra superior
 * (plegados) y la moneda principal. En pantallas estrechas se apilan.
 */
export default function DisplayPreferences() {
  return (
    <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4">
        <MarketPreferences />
      </div>
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4">
        <CurrencyPreference />
      </div>
    </div>
  );
}
