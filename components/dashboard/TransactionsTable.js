'use client';

import Amount from '../Amount';

import { useState, useEffect } from 'react';
import { useBackdropClose } from '@/lib/hooks/useBackdropClose';
import { readApiError, todayInputValue } from '@/lib/hooks/formHelpers';
import { formatQuantity, formatSignedCurrency, formatUsd as formatCurrency } from '@/lib/utils/formatters';
import AssetTypeBadge from './AssetTypeBadge';
import DeleteConfirmModal from './DeleteConfirmModal';
import FormError from './FormError';
import RowMenu from './RowMenu';
import TablePagination from './TablePagination';
import { amountWithFees, transactionTotals } from '@/lib/utils/transactionTotals';
import { BODY_ROW, CARD_ITEM, CARD_LIST, HEAD_ROW, TD_NUM, TD_TEXT, TH_NUM, TH_TEXT } from './tableStyles';

const QUANTITY_EPSILON = 1e-8;
const NETWORK_ERROR = 'No se pudo conectar con el servidor. Inténtalo de nuevo.';

/**
 * Unidades de un ticker que quedan realmente en cartera (compras − ventas, mínimo 0).
 * Debe calcularse con TODAS las transacciones, no con las filtradas de la tabla.
 */
function remainingQuantity(transactions, ticker) {
  let quantity = 0;

  for (const tx of transactions || []) {
    if (tx.assetTicker !== ticker) continue;
    const amount = Number(tx.quantity) || 0;
    if (tx.type === 'BUY') quantity += amount;
    else if (tx.type === 'SELL') quantity -= amount;
  }

  if (quantity < QUANTITY_EPSILON) return 0;
  return Number(quantity.toFixed(8));
}

/**
 * @param {Array} data - Transacciones a mostrar (pueden venir filtradas).
 * @param {Array} [allTransactions] - Todas las transacciones del usuario; se usan para saber
 *   cuánto queda en cartera al vender. Si no se pasa, se usa `data`.
 */
export default function TransactionsTable({ data, allTransactions, onTransactionUpdated }) {
  const [sellModalData, setSellModalData] = useState(null);
  const [editModalData, setEditModalData] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // Al cambiar los datos (filtros, recarga) se vuelve a la primera página.
  // Se deriva durante el render (patrón recomendado por React) en vez de en un efecto.
  const [prevData, setPrevData] = useState(data);
  if (prevData !== data) {
    setPrevData(data);
    setCurrentPage(1);
  }

  if (!data || data.length === 0) {
    return (
      <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
        <h3 className="text-white text-lg font-semibold mb-4">Historial de Transacciones</h3>
        <p className="text-zinc-400 text-center py-8">
          No hay transacciones registradas
        </p>
      </div>
    );
  }

  const formatDate = (dateString) => {
    return new Date(dateString).toLocaleDateString('es-ES', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const getAssetColor = (type) => {
    if (type === 'CRYPTO') return 'bg-yellow-600';
    if (type === 'FIAT') return 'bg-green-500';
    return 'bg-blue-500';
  };

  const getTransactionTypeStyle = (type) => {
    if (type === 'BUY') {
      return {
        bgClass: 'bg-green-500/10',
        textClass: 'text-green-500',
        label: 'Compra'
      };
    }
    return {
      bgClass: 'bg-red-500/10',
      textClass: 'text-red-500',
      label: 'Venta'
    };
  };

  // Ordenar por fecha de más reciente a más antiguo
  const sortedData = [...data].sort((a, b) => 
    new Date(b.date) - new Date(a.date)
  );

  const totalPages = Math.max(1, Math.ceil(sortedData.length / itemsPerPage));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * itemsPerPage;
  const visibleData = sortedData.slice(startIndex, startIndex + itemsPerPage);

  // Calcular totales
  const { bought: totalBuyAmount, sold: totalSellAmount } = transactionTotals(sortedData);

  /** Menú de acciones de una fila; lo comparten la tabla y las tarjetas de móvil */
  const renderRowMenu = (transaction) => (
    <RowMenu
      label={`Acciones de la ${transaction.type === 'BUY' ? 'compra' : 'venta'} de ${transaction.assetTicker}`}
      actions={{
        ...(transaction.type === 'BUY' && { sell: () => setSellModalData(transaction) }),
        edit: () => setEditModalData(transaction),
        delete: () => setDeleteConfirm(transaction),
      }}
    />
  );

  const handleDelete = async (transactionId) => {
    const token = localStorage.getItem('auth_token');
    const response = await fetch(`/api/transactions/${transactionId}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${token}`,
      },
    });

    if (!response.ok) throw new Error(await readApiError(response, 'No se pudo borrar la transacción'));
    if (onTransactionUpdated) onTransactionUpdated();
  };

  return (
    <>
      <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl p-6">
        <h3 className="mb-4 text-white text-lg font-semibold">Historial de Transacciones</h3>

        {/* Móvil: una tarjeta por operación. La tabla de nueve columnas obligaba a deslizar a lo
            ancho y solo dejaba ver la fecha, el ticker y el tipo. */}
        <ul className={CARD_LIST}>
          {visibleData.map((transaction, index) => {
            const txType = getTransactionTypeStyle(transaction.type);

            return (
              <li key={transaction.id || index} className={CARD_ITEM}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${getAssetColor(transaction.asset?.type)}`} />
                      <span className="font-semibold text-white">{transaction.assetTicker}</span>
                      <AssetTypeBadge type={transaction.asset?.type} />
                      <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${txType.bgClass} ${txType.textClass}`}>
                        {txType.label}
                      </span>
                    </div>
                    <div className="mt-1 text-xs tabular-nums text-zinc-400">
                      {formatDate(transaction.date)} · <Amount>{formatQuantity(transaction.quantity)}</Amount> ×{' '}
                      {formatCurrency(transaction.pricePerUnit)}
                    </div>
                    {transaction.fees ? (
                      <div className="mt-0.5 text-xs tabular-nums text-zinc-500">Comisión {formatCurrency(transaction.fees)}</div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-start gap-1">
                    <div className={`pt-0.5 text-right font-semibold tabular-nums ${transaction.type === 'BUY' ? 'text-red-400' : 'text-green-400'}`}>
                      <Amount>{formatSignedCurrency(transaction.type === 'BUY' ? -amountWithFees(transaction) : amountWithFees(transaction), 'USD')}</Amount>
                    </div>
                    {renderRowMenu(transaction)}
                  </div>
                </div>
              </li>
            );
          })}
          <li className="flex items-center justify-between gap-3 border-t border-zinc-700 pt-3">
            <span className="font-bold text-white">Balance neto</span>
            <span className={`text-lg font-bold tabular-nums ${(totalSellAmount - totalBuyAmount) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
              <Amount>{formatCurrency(totalSellAmount - totalBuyAmount)}</Amount>
            </span>
          </li>
        </ul>

        <div className="relative hidden overflow-x-auto md:block">
          <table className="w-full">
            <thead>
              <tr className={HEAD_ROW}>
                <th className={TH_TEXT}>Fecha</th>
                <th className={TH_TEXT}>Ticker</th>
                <th className={TH_TEXT}>Tipo</th>
                <th className={TH_TEXT}>Operación</th>
                <th className={TH_NUM}>Cantidad</th>
                <th className={TH_NUM}>Precio</th>
                <th className={TH_NUM}>Comisiones</th>
                <th className={TH_NUM}>Importe</th>
                <th className={TH_NUM}><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {visibleData.map((transaction, index) => {
                const txType = getTransactionTypeStyle(transaction.type);
                const totalWithFees = amountWithFees(transaction);
                return (
                  <tr key={transaction.id || index} className={BODY_ROW}>
                    <td className={`${TD_TEXT} py-4 text-zinc-300 text-sm whitespace-nowrap`}>
                      {formatDate(transaction.date)}
                    </td>
                    <td className={`${TD_TEXT} py-4`}>
                      <div className="flex items-center gap-2">
                        <div className={`w-2 h-2 rounded-full ${getAssetColor(transaction.asset?.type)}`}></div>
                        <span className="text-white font-semibold">{transaction.assetTicker}</span>
                      </div>
                    </td>
                    <td className={`${TD_TEXT} py-4`}>
                      <AssetTypeBadge type={transaction.asset?.type} />
                    </td>
                    <td className={`${TD_TEXT} py-4`}>
                      <span className={`inline-flex items-center px-3 py-1 rounded-md text-sm font-semibold ${txType.bgClass} ${txType.textClass}`}>
                        {txType.label}
                      </span>
                    </td>
                    <td className={`${TD_NUM} py-4 text-zinc-300`}>
                      <Amount>{formatQuantity(transaction.quantity)}</Amount>
                    </td>
                    <td className={`${TD_NUM} py-4 text-zinc-300`}>
                      {formatCurrency(transaction.pricePerUnit)}
                    </td>
                    <td className={`${TD_NUM} py-4 text-zinc-400 text-sm`}>
                      {transaction.fees ? formatCurrency(transaction.fees) : '—'}
                    </td>
                    <td className={`${TD_NUM} py-4 font-semibold ${
                      transaction.type === 'BUY' ? 'text-red-400' : 'text-green-400'
                    }`}>
                      <Amount>{formatSignedCurrency(transaction.type === 'BUY' ? -totalWithFees : totalWithFees, 'USD')}</Amount>
                    </td>
                    <td className={`${TD_NUM} py-4`}>
                      <div className="inline-block">{renderRowMenu(transaction)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-zinc-700">
                <td colSpan="7" className={`${TD_NUM} py-4 text-white font-bold`}>
                  Balance neto
                </td>
                <td className={`${TD_NUM} py-4 font-bold text-lg ${
                  (totalSellAmount - totalBuyAmount) >= 0
                    ? 'text-green-500'
                    : 'text-red-500'
                }`}>
                  <Amount>{formatCurrency(totalSellAmount - totalBuyAmount)}</Amount>
                </td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>

        <TablePagination
          page={safeCurrentPage}
          totalPages={totalPages}
          start={startIndex}
          pageSize={itemsPerPage}
          total={sortedData.length}
          noun="transacciones"
          onChange={setCurrentPage}
        />
      </div>

      {/* Modales: se montan solo mientras están abiertos y con `key`, así cada apertura
          empieza con el estado limpio y no arrastra datos de la transacción anterior. */}
      {sellModalData && (
        <SellModal
          key={sellModalData.id}
          transaction={sellModalData}
          availableQuantity={remainingQuantity(allTransactions || data, sellModalData.assetTicker)}
          onClose={() => setSellModalData(null)}
          onSuccess={() => {
            setSellModalData(null);
            if (onTransactionUpdated) onTransactionUpdated();
          }}
        />
      )}

      {editModalData && (
        <EditModal
          key={editModalData.id}
          transaction={editModalData}
          onClose={() => setEditModalData(null)}
          onSuccess={() => {
            setEditModalData(null);
            if (onTransactionUpdated) onTransactionUpdated();
          }}
        />
      )}

      {deleteConfirm && (
        <DeleteConfirmModal onClose={() => setDeleteConfirm(null)} onDelete={() => handleDelete(deleteConfirm.id)}>
          ¿Borrar la {deleteConfirm.type === 'BUY' ? 'compra' : 'venta'} de{' '}
          <strong className="text-white">{deleteConfirm.assetTicker}</strong> del {formatDate(deleteConfirm.date)}?
        </DeleteConfirmModal>
      )}
    </>
  );
}

// Modal para vender
function SellModal({ transaction, availableQuantity, onClose, onSuccess }) {
  const [sellType, setSellType] = useState('total');
  const [quantity, setQuantity] = useState('');
  const [date, setDate] = useState(todayInputValue);
  const [pricePerUnit, setPricePerUnit] = useState('');
  const [fees, setFees] = useState('0');
  const [loading, setLoading] = useState(false);
  const [loadingPrice, setLoadingPrice] = useState(true);
  const [submitError, setSubmitError] = useState(null);
  const backdropProps = useBackdropClose(onClose);

  const ticker = transaction.assetTicker;

  // Lo máximo que se puede vender desde esta fila: su cantidad original, pero nunca más de lo
  // que queda en cartera de ese ticker (parte puede haberse vendido ya).
  const maxSellQuantity = Math.min(Number(transaction.quantity) || 0, availableQuantity);
  const nothingToSell = maxSellQuantity <= 0;

  // Precio actual del asset al abrir el modal. Si el modal se cierra (o se abre para otro
  // activo) antes de que llegue la respuesta, esta se descarta.
  useEffect(() => {
    let ignore = false;

    const fetchCurrentPrice = async () => {
      try {
        const token = localStorage.getItem('auth_token');
        const response = await fetch(`/api/assets/${encodeURIComponent(ticker)}`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });

        if (response.ok) {
          const data = await response.json();
          if (!ignore && data.currentPrice) {
            setPricePerUnit(data.currentPrice.toString());
          }
        }
      } catch (error) {
        console.error('Error fetching current price:', error);
      } finally {
        if (!ignore) setLoadingPrice(false);
      }
    };

    fetchCurrentPrice();

    return () => {
      ignore = true;
    };
  }, [ticker]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading || nothingToSell) return;

    const sellQuantity = sellType === 'total' ? maxSellQuantity : parseFloat(quantity);
    if (!(sellQuantity > 0) || sellQuantity > maxSellQuantity + QUANTITY_EPSILON) {
      setSubmitError(`La cantidad debe estar entre 0 y ${formatQuantity(maxSellQuantity)}`);
      return;
    }

    setLoading(true);
    setSubmitError(null);

    try {
      const token = localStorage.getItem('auth_token');

      const response = await fetch('/api/transactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          ticker,
          type: 'SELL',
          assetType: transaction.asset?.type || 'STOCK',
          quantity: sellQuantity,
          pricePerUnit: parseFloat(pricePerUnit),
          fees: parseFloat(fees) || 0,
          date: date,
        }),
      });

      if (response.ok) {
        onSuccess();
      } else {
        setSubmitError(await readApiError(response, 'No se pudo registrar la venta'));
      }
    } catch (error) {
      console.error('Error:', error);
      setSubmitError(NETWORK_ERROR);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 m-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" {...backdropProps}>
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-xl font-bold text-white mb-4">Vender {ticker}</h3>

        <form onSubmit={handleSubmit} className="space-y-4">
          {nothingToSell && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
              No quedan unidades de {ticker} en cartera: ya se han vendido.
            </p>
          )}

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">Tipo de Venta</label>
            <div className="flex gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  value="total"
                  checked={sellType === 'total'}
                  onChange={(e) => setSellType(e.target.value)}
                  className="text-primary"
                />
                <span className="text-white">Total ({formatQuantity(maxSellQuantity)})</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  value="partial"
                  checked={sellType === 'partial'}
                  onChange={(e) => setSellType(e.target.value)}
                  className="text-primary"
                />
                <span className="text-white">Parcial</span>
              </label>
            </div>
          </div>

          {sellType === 'partial' && (
            <div>
              <label className="block text-sm font-medium text-zinc-300 mb-2">Cantidad</label>
              <input
                type="number"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                min="0"
                max={maxSellQuantity}
                required
                className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white"
              />
              <p className="text-xs text-zinc-500 mt-1">Máximo: {formatQuantity(maxSellQuantity)}</p>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">
              Precio por Unidad (Actual)
              {loadingPrice && <span className="text-xs text-zinc-500 ml-2">Cargando precio...</span>}
            </label>
            <input
              type="number"
              step="any"
              value={pricePerUnit}
              onChange={(e) => setPricePerUnit(e.target.value)}
              required
              disabled={loadingPrice}
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white disabled:opacity-50"
              placeholder="Precio actual de venta"
            />
            <p className="text-xs text-zinc-500 mt-1">
              Precio de compra original: {formatCurrency(transaction.pricePerUnit)}
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">Comisiones</label>
            <input
              type="number"
              step="any"
              value={fees}
              onChange={(e) => setFees(e.target.value)}
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">Fecha</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white"
            />
          </div>

          <FormError message={submitError} />

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary flex-1"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading || nothingToSell}
              className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? 'Vendiendo...' : 'Vender'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Modal para editar (se monta con `key` por transacción: el estado inicial sale de las props)
function EditModal({ transaction, onClose, onSuccess }) {
  const [formData, setFormData] = useState(() => ({
    type: transaction.type,
    quantity: transaction.quantity.toString(),
    pricePerUnit: transaction.pricePerUnit.toString(),
    fees: (transaction.fees || 0).toString(),
    date: new Date(transaction.date).toISOString().split('T')[0],
  }));
  const [loading, setLoading] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const backdropProps = useBackdropClose(onClose);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;

    setLoading(true);
    setSubmitError(null);

    try {
      const token = localStorage.getItem('auth_token');
      const response = await fetch(`/api/transactions/${transaction.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          type: formData.type,
          quantity: parseFloat(formData.quantity),
          pricePerUnit: parseFloat(formData.pricePerUnit),
          // Con el campo vacío parseFloat da NaN, que viaja como null y la API lo rechaza
          fees: parseFloat(formData.fees) || 0,
          date: formData.date,
        }),
      });

      if (response.ok) {
        onSuccess();
      } else {
        setSubmitError(await readApiError(response, 'No se pudo guardar la transacción'));
      }
    } catch (error) {
      console.error('Error:', error);
      setSubmitError(NETWORK_ERROR);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 m-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" {...backdropProps}>
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-xl font-bold text-white mb-4">Editar Transacción</h3>
        
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">Tipo</label>
            <select
              value={formData.type}
              onChange={(e) => setFormData(prev => ({ ...prev, type: e.target.value }))}
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white"
            >
              <option value="BUY">Compra</option>
              <option value="SELL">Venta</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">Cantidad</label>
            <input
              type="number"
              step="any"
              value={formData.quantity}
              onChange={(e) => setFormData(prev => ({ ...prev, quantity: e.target.value }))}
              required
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">Precio por Unidad</label>
            <input
              type="number"
              step="any"
              value={formData.pricePerUnit}
              onChange={(e) => setFormData(prev => ({ ...prev, pricePerUnit: e.target.value }))}
              required
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">Comisiones</label>
            <input
              type="number"
              step="any"
              value={formData.fees}
              onChange={(e) => setFormData(prev => ({ ...prev, fees: e.target.value }))}
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">Fecha</label>
            <input
              type="date"
              value={formData.date}
              onChange={(e) => setFormData(prev => ({ ...prev, date: e.target.value }))}
              required
              className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white"
            />
          </div>

          <FormError message={submitError} />

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary flex-1"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="btn-primary flex-1"
            >
              {loading ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
