import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import {
  findTransactionById,
  findTransactionsByUser,
} from '@/lib/repository/transaction.repository';
import { StakingError, deleteTransactionWithStaking, updateTransactionWithStaking } from '@/lib/repository/staking.repository';
import { checkSellCoverage } from '@/lib/utils/portfolio';
import { formatCoverageQuantity } from '@/lib/utils/transactionRules';
import { jsonError, parsePositiveInt, readJsonBody, validationError } from '@/lib/api/http';
import { validateTransactionUpdate } from '@/lib/validation/transaction';

async function loadOwnedTransaction(request, params) {
  const auth = await requireUser(request);
  if (auth.error) return { error: auth.error };

  const { id } = await params;
  const transactionId = parsePositiveInt(id);
  if (!transactionId) {
    return { error: jsonError('ID inválido', 400) };
  }

  const transaction = await findTransactionById(transactionId);
  if (!transaction || transaction.userId !== auth.userId) {
    return { error: jsonError('Transacción no encontrada', 404) };
  }

  return { userId: auth.userId, transaction };
}

// GET /api/transactions/[id] - Obtener una transacción específica
export async function GET(request, { params }) {
  try {
    const result = await loadOwnedTransaction(request, params);
    if (result.error) return result.error;

    return NextResponse.json(result.transaction);
  } catch (error) {
    console.error('Error fetching transaction:', error);
    return jsonError('Error al obtener transacción', 500);
  }
}

// PUT /api/transactions/[id] - Actualizar una transacción
export async function PUT(request, { params }) {
  try {
    const result = await loadOwnedTransaction(request, params);
    if (result.error) return result.error;

    const body = (await readJsonBody(request)) || {};
    // Una recompensa de staking es una compra a coste 0: su precio no se toca, el resto sí
    if (result.transaction.pricePerUnit === 0 && Number(body.pricePerUnit) === 0) delete body.pricePerUnit;

    const validation = validateTransactionUpdate(body);
    if (!validation.ok) return validationError(validation);

    // El cambio (cantidad, fecha, tipo...) no puede dejar ventas de ese activo sin cubrir
    const { transaction } = result;
    const current = await findTransactionsByUser(result.userId, { ticker: transaction.assetTicker });
    const simulated = current.map((tx) => (tx.id === transaction.id ? { ...tx, ...validation.data } : tx));
    const coverage = checkSellCoverage(current, simulated);

    if (!coverage.ok) {
      return jsonError(
        `Con este cambio quedarían ventas sin cubrir: faltarían ${formatCoverageQuantity(coverage.missingQuantity)} ${transaction.assetTicker} en cartera`,
        400
      );
    }

    await updateTransactionWithStaking(transaction, validation.data);

    return NextResponse.json({ message: 'Transacción actualizada exitosamente' });
  } catch (error) {
    if (error instanceof StakingError) return jsonError(error.message, error.status);
    console.error('Error updating transaction:', error);
    return jsonError('Error al actualizar transacción', 500);
  }
}

// DELETE /api/transactions/[id] - Eliminar una transacción
export async function DELETE(request, { params }) {
  try {
    const result = await loadOwnedTransaction(request, params);
    if (result.error) return result.error;

    // Borrar una compra no puede dejar sin respaldo ventas posteriores
    const { transaction } = result;
    if (transaction.type === 'BUY') {
      const current = await findTransactionsByUser(result.userId, { ticker: transaction.assetTicker });
      const simulated = current.filter((tx) => tx.id !== transaction.id);
      const coverage = checkSellCoverage(current, simulated);

      if (!coverage.ok) {
        return jsonError(
          `No puedes eliminar esta compra: hay ventas que dependen de ella (faltarían ${formatCoverageQuantity(coverage.missingQuantity)} ${transaction.assetTicker}). Elimina o ajusta antes esas ventas.`,
          400
        );
      }
    }

    await deleteTransactionWithStaking(transaction);

    return NextResponse.json({ message: 'Transacción eliminada exitosamente' });
  } catch (error) {
    if (error instanceof StakingError) return jsonError(error.message, error.status);
    console.error('Error deleting transaction:', error);
    return jsonError('Error al eliminar transacción', 500);
  }
}
