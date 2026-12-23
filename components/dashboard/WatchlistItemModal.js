'use client';

import { useMemo, useState } from 'react';
import { formatPrice, formatSignedPercent } from '@/lib/utils/formatters';
import { priceOrderError } from '@/lib/validation/watchlist';
import { CloseIcon, PlusIcon } from '@/components/icons';
import FormError from './FormError';

const PRICES = [
  { field: 'buyPrice', label: 'Precio de compra (opcional)', hint: 'Te interesa si baja hasta aquí' },
  { field: 'sellPrice', label: 'Precio de venta (opcional)', hint: 'Venderías si sube hasta aquí' },
];

/**
 * Alta y edición de un activo de la watchlist. Se monta al abrirse y con `key`: los campos salen del
 * activo y no hace falta sincronizarlos con un efecto.
 *
 * @param {{ item?: object|null, focusField?: string, onClose: () => void,
 *   onSave: (values: object) => Promise<void>, existingAssets?: Array<object> }} props
 *   `item`: el activo que se edita; sin él, es un alta
 */
export default function WatchlistItemModal({ item = null, focusField, onClose, onSave, existingAssets }) {
  const [ticker, setTicker] = useState(item?.assetTicker ?? '');
  const [prices, setPrices] = useState({ buyPrice: item?.buyPrice ?? '', sellPrice: item?.sellPrice ?? '' });
  const [notes, setNotes] = useState(item?.notes ?? '');
  // Ticker elegido de la lista: mientras el campo siga valiendo eso, no se vuelven a sugerir activos
  const [pickedTicker, setPickedTicker] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  // Assets existentes que coinciden con lo escrito
  const suggestions = useMemo(() => {
    if (!ticker || ticker.length < 2 || ticker === pickedTicker) return [];

    const query = ticker.toLowerCase();
    return (existingAssets || [])
      .filter(asset =>
        asset.ticker.toLowerCase().includes(query) ||
        asset.name?.toLowerCase().includes(query)
      )
      .slice(0, 5);
  }, [ticker, pickedTicker, existingAssets]);

  // Precio actual, para decir a qué distancia queda cada precio
  const currentPrice =
    Number(item?.currentPrice ?? (existingAssets || []).find((asset) => asset.ticker === ticker.trim())?.currentPrice) || 0;

  const hintFor = ({ field, hint }) => {
    const value = parseFloat(prices[field]);
    return currentPrice > 0 && value > 0
      ? `A ${formatSignedPercent((value / currentPrice - 1) * 100, 1)} del precio actual`
      : hint;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!ticker.trim() || isLoading) return;

    const values = {
      buyPrice: prices.buyPrice === '' ? null : parseFloat(prices.buyPrice),
      sellPrice: prices.sellPrice === '' ? null : parseFloat(prices.sellPrice),
      notes: notes.trim() || null,
    };
    const orderError = priceOrderError(values);
    if (orderError) {
      setSubmitError(orderError);
      return;
    }

    setIsLoading(true);
    setSubmitError(null);
    try {
      await onSave(item ? values : { ...values, assetTicker: ticker.trim() });
      onClose();
    } catch (error) {
      console.error('Error saving watchlist item:', error);
      setSubmitError(error.message || 'No se pudo guardar el activo');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSuggestionClick = (asset) => {
    setTicker(asset.ticker);
    setPickedTicker(asset.ticker);
  };

  return (
    <div className="fixed inset-0 m-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label={item ? `Editar ${item.assetTicker}` : 'Añadir a Watchlist'} className="relative m-4 max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900 p-6">
        <button
          onClick={onClose}
          type="button"
          aria-label="Cerrar"
          className="absolute top-4 right-4 text-zinc-400 hover:text-white transition-colors"
        >
          <CloseIcon className="w-5 h-5" />
        </button>

        <div className="mb-4">
          <h3 className="text-xl font-bold text-white">{item ? `Editar ${item.assetTicker}` : 'Añadir a Watchlist'}</h3>
          {item && (
            <p className="mt-0.5 text-sm tabular-nums text-zinc-400">
              {currentPrice > 0 ? `Precio actual ${formatPrice(currentPrice)}` : 'Todavía sin precio de mercado'}
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!item && (
            <div className="relative">
              <label htmlFor="watch-ticker" className="block text-sm font-medium text-zinc-400 mb-2">
                Ticker <span className="text-red-500">*</span>
              </label>
              <input
                id="watch-ticker"
                type="text"
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                className="w-full bg-zinc-800 text-white border border-zinc-700 rounded-lg px-4 py-2 focus:outline-none focus:border-blue-500"
                placeholder="AAPL, BTC, etc."
                required
              />
            
              {suggestions.length > 0 && (
                <div className="absolute z-10 w-full mt-1 bg-zinc-800 border border-zinc-700 rounded-lg shadow-xl max-h-48 overflow-y-auto">
                  {suggestions.map((asset) => (
                    <button
                      key={asset.ticker}
                      type="button"
                      onClick={() => handleSuggestionClick(asset)}
                      className="w-full text-left px-4 py-2 hover:bg-zinc-700 transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-white font-semibold">{asset.ticker}</span>
                          <span className="text-xs text-zinc-500 ml-2">{asset.name}</span>
                        </div>
                        <span className={`text-xs px-2 py-0.5 rounded ${
                          asset.type === 'CRYPTO' 
                            ? 'bg-orange-500/20 text-orange-400' 
                            : 'bg-blue-500/20 text-blue-400'
                        }`}>
                          {asset.type}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {PRICES.map((price) => (
            <div key={price.field}>
              <label htmlFor={`watch-${price.field}`} className="block text-sm font-medium text-zinc-400 mb-2">
                {price.label}
              </label>
              <input
                id={`watch-${price.field}`}
                type="number"
                step="any"
                min="0"
                autoFocus={focusField === price.field}
                value={prices[price.field]}
                onChange={(e) => setPrices((prev) => ({ ...prev, [price.field]: e.target.value }))}
                className="w-full bg-zinc-800 text-white border border-zinc-700 rounded-lg px-4 py-2 focus:outline-none focus:border-blue-500"
                placeholder="0.00"
              />
              <p className="mt-1 text-xs tabular-nums text-zinc-500">{hintFor(price)}</p>
            </div>
          ))}

          <div>
            <label htmlFor="watch-notes" className="block text-sm font-medium text-zinc-400 mb-2">
              Notas (opcional)
            </label>
            <textarea
              id="watch-notes"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-zinc-800 text-white border border-zinc-700 rounded-lg px-4 py-2 focus:outline-none focus:border-blue-500 resize-none"
              placeholder="¿Por qué te interesa este activo?"
              rows="3"
            />
          </div>

          <FormError message={submitError} />

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 bg-zinc-800 text-zinc-300 rounded-lg hover:bg-zinc-700 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isLoading || !ticker.trim()}
              className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {isLoading ? (
                'Guardando...'
              ) : item ? (
                'Guardar'
              ) : (
                <>
                  <PlusIcon className="w-4 h-4" />
                  Añadir
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
