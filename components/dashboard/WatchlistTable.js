'use client';

import { useState, useEffect } from 'react';
import { TargetIcon } from '@/components/icons';
import { formatUsd as formatCurrency } from '@/lib/utils/formatters';
import FormError from './FormError';

export default function WatchlistTable({ watchlist, onDelete, onEdit }) {
  const [editingId, setEditingId] = useState(null);
  const [editData, setEditData] = useState({ targetPrice: '', notes: '' });
  const [openMenuId, setOpenMenuId] = useState(null);
  const [editError, setEditError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  // Cerrar menú al hacer clic fuera
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!event.target.closest?.('[data-row-menu]')) {
        setOpenMenuId(null);
      }
    };

    if (openMenuId !== null) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [openMenuId]);

  const handleEditStart = (item) => {
    setEditingId(item.id);
    setEditError(null);
    setEditData({
      targetPrice: item.targetPrice || '',
      notes: item.notes || '',
    });
  };

  const handleEditSave = async (id) => {
    if (isSaving) return;

    setIsSaving(true);
    setEditError(null);

    try {
      await onEdit(id, {
        targetPrice: editData.targetPrice ? parseFloat(editData.targetPrice) : null,
        notes: editData.notes || null,
      });
      setEditingId(null);
      setOpenMenuId(null);
    } catch (error) {
      // El modal sigue abierto con el mensaje de la API (p. ej. precio objetivo no válido)
      setEditError(error.message || 'No se pudo actualizar la watchlist');
    } finally {
      setIsSaving(false);
    }
  };

  const handleEditCancel = () => {
    setEditingId(null);
    setEditError(null);
    setEditData({ targetPrice: '', notes: '' });
    setOpenMenuId(null);
  };

  const formatPercentage = (value) => {
    if (value === null || value === undefined) return '-';
    const color = value >= 0 ? 'text-emerald-400' : 'text-rose-400';
    return (
      <span className={color}>
        {value >= 0 ? '+' : ''}{value.toFixed(2)}%
      </span>
    );
  };

  const getTargetProgress = (item) => {
    if (!item.targetPrice || item.currentPrice === null || item.currentPrice === undefined) {
      return null;
    }

    const ratio = (item.currentPrice / item.targetPrice) * 100;
    return Math.min(Math.max(ratio, 0), 100);
  };

  const typeBadge = (item) => (
    <span
      className={`text-[11px] font-medium px-2.5 py-1 rounded-md border ${
        item.type === 'CRYPTO'
          ? 'bg-orange-500/20 text-orange-300 border-orange-500/20'
          : 'bg-blue-500/20 text-blue-300 border-blue-500/20'
      }`}
    >
      {item.type}
    </span>
  );

  const targetBadge = (
    <span className="flex items-center gap-1 text-xs bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-md border border-emerald-500/20">
      <TargetIcon className="w-3 h-3" />
      Objetivo
    </span>
  );

  const progressBar = (item) => (
    <div
      className={`h-full rounded-full ${
        item.targetReached
          ? 'bg-linear-to-r from-emerald-500 to-green-400'
          : 'bg-linear-to-r from-blue-500 to-cyan-400'
      }`}
      style={{ width: `${getTargetProgress(item) || 0}%` }}
    />
  );

  /** Menú de acciones de un activo; lo comparten la tabla y las tarjetas de móvil */
  const renderRowMenu = (item) => (
    <div data-row-menu className="relative">
      <button
        onClick={() => setOpenMenuId(openMenuId === item.id ? null : item.id)}
        className="text-zinc-400 hover:text-white transition-colors p-1.5 rounded-md hover:bg-zinc-800"
      >
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
          <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
        </svg>
      </button>

      {openMenuId === item.id && (
        <div className="absolute right-0 mt-2 w-48 bg-zinc-800 border border-zinc-700 rounded-lg shadow-lg shadow-black/50 z-10 overflow-hidden">
          <button
            onClick={() => {
              handleEditStart(item);
              setOpenMenuId(null);
            }}
            className="w-full text-left px-4 py-2 text-sm text-white hover:bg-zinc-700 transition-colors flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            Editar
          </button>
          <button
            onClick={() => {
              onDelete(item.id);
              setOpenMenuId(null);
            }}
            className="w-full text-left px-4 py-2 text-sm text-red-400 hover:bg-zinc-700 transition-colors flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
            Borrar
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Móvil: una tarjeta por activo. La tabla de siete columnas mide más de 700 px y se salía
          de la pantalla arrastrando toda la página. */}
      <ul className="divide-y divide-zinc-800/50 md:hidden">
        {watchlist.length === 0 ? (
          <li className="px-5 py-12 text-center text-zinc-500">
            No tienes activos en tu watchlist. Añade algunos para empezar a seguirlos.
          </li>
        ) : (
          watchlist.map((item) => (
            <li key={item.id} className="px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">{item.assetTicker}</span>
                    {typeBadge(item)}
                    {item.targetReached && targetBadge}
                  </div>
                  <div className="mt-1 text-xs text-zinc-500">{item.name}</div>
                </div>
                <div className="shrink-0">{renderRowMenu(item)}</div>
              </div>

              <div className="mt-3 flex items-end justify-between gap-3">
                <div>
                  <div className="text-xs text-zinc-500">Precio actual</div>
                  <div className="font-semibold text-white">{formatCurrency(item.currentPrice)}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-zinc-500">Precio objetivo</div>
                  <div className="text-zinc-300">{item.targetPrice ? formatCurrency(item.targetPrice) : '-'}</div>
                </div>
              </div>

              {item.targetPrice ? (
                <div className="mt-3 flex items-center gap-3">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">{progressBar(item)}</div>
                  <span className="shrink-0 text-sm font-semibold">{formatPercentage(item.priceVsTarget)}</span>
                </div>
              ) : (
                <div className="mt-3 text-sm text-zinc-500">Sin objetivo</div>
              )}

              {item.notes && <p className="mt-2 text-sm text-zinc-400">{item.notes}</p>}
            </li>
          ))
        )}
      </ul>

      <div className="hidden md:block">
        <table className="w-full">
          <thead>
            <tr className="border-b border-zinc-800">
              <th className="text-center text-xs uppercase tracking-wide font-medium text-zinc-500 py-3 px-4">Ticker</th>
              <th className="text-center text-xs uppercase tracking-wide font-medium text-zinc-500 py-3 px-4">Tipo</th>
              <th className="text-center text-xs uppercase tracking-wide font-medium text-zinc-500 py-3 px-4">Precio Actual</th>
              <th className="text-center text-xs uppercase tracking-wide font-medium text-zinc-500 py-3 px-4">Precio Objetivo</th>
              <th className="text-center text-xs uppercase tracking-wide font-medium text-zinc-500 py-3 px-4">Progreso</th>
              <th className="text-center text-xs uppercase tracking-wide font-medium text-zinc-500 py-3 px-4">Notas</th>
              <th className="text-center text-xs uppercase tracking-wide font-medium text-zinc-500 py-3 px-4">Acciones</th>
            </tr>
          </thead>
        <tbody>
          {watchlist.length === 0 ? (
            <tr>
              <td colSpan="7" className="text-center py-12 text-zinc-500">
                No tienes activos en tu watchlist. Añade algunos para empezar a seguirlos.
              </td>
            </tr>
          ) : (
            watchlist.map((item) => (
              <tr key={item.id} className="border-b border-zinc-800/50 hover:bg-zinc-800/25 transition-colors">
                <td className="py-4 px-4">
                  <div className="flex items-center justify-center gap-2">
                    <span className="font-semibold text-white">{item.assetTicker}</span>
                    {item.targetReached && targetBadge}
                  </div>
                  <div className="text-center">
                    <span className="text-xs text-zinc-500">{item.name}</span>
                  </div>
                </td>
                <td className="py-4 px-4 text-center">
                  {typeBadge(item)}
                </td>
                <td className="py-4 px-4 text-center text-white font-semibold">
                  {formatCurrency(item.currentPrice)}
                </td>
                <td className="py-4 px-4 text-center">
                  <span className="text-zinc-300">
                    {item.targetPrice ? formatCurrency(item.targetPrice) : '-'}
                  </span>
                </td>
                <td className="py-4 px-4 text-center font-semibold">
                  {item.targetPrice ? (
                    <div className="space-y-2">
                      {formatPercentage(item.priceVsTarget)}
                      <div className="h-1.5 max-w-35 mx-auto overflow-hidden rounded-full bg-zinc-800">
                        {progressBar(item)}
                      </div>
                    </div>
                  ) : (
                    <span className="text-zinc-500 text-sm">Sin objetivo</span>
                  )}
                </td>
                <td className="py-4 px-4 text-center">
                  <span className="text-sm text-zinc-400 truncate block max-w-56 mx-auto">
                    {item.notes || '-'}
                  </span>
                </td>
                <td className="py-4 px-4 text-center">
                  <div className="inline-block">{renderRowMenu(item)}</div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      </div>

      {/* Modal de edición inline */}
      {editingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6 w-full max-w-md">
            <h3 className="text-xl font-bold text-white mb-4">Editar Watchlist</h3>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-2">
                  Precio Objetivo
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={editData.targetPrice}
                  onChange={(e) => setEditData({ ...editData, targetPrice: e.target.value })}
                  className="w-full bg-zinc-800 text-white border border-zinc-700 rounded-lg px-4 py-2 focus:outline-none focus:border-blue-500"
                  placeholder="0.00"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-2">
                  Notas
                </label>
                <textarea
                  value={editData.notes}
                  onChange={(e) => setEditData({ ...editData, notes: e.target.value })}
                  className="w-full bg-zinc-800 text-white border border-zinc-700 rounded-lg px-4 py-2 focus:outline-none focus:border-blue-500 resize-none"
                  placeholder="Añadir notas..."
                  rows="3"
                />
              </div>
            </div>

            <FormError message={editError} className="mt-4" />

            <div className="flex gap-3 mt-6">
              <button
                onClick={handleEditCancel}
                className="flex-1 px-4 py-2 bg-zinc-800 text-zinc-300 rounded-lg hover:bg-zinc-700 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={() => handleEditSave(editingId)}
                disabled={isSaving}
                className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSaving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
