import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/request';
import { StakingError, deleteStakingEvent, findStakingEventById, updateStakingEvent } from '@/lib/repository/staking.repository';
import { jsonError, parsePositiveInt, readJsonBody, validationError } from '@/lib/api/http';
import { validateNewStakingPosition, validateReward, validateUnstake } from '@/lib/validation/staking';

const VALIDATORS = { STAKE: validateNewStakingPosition, UNSTAKE: validateUnstake, REWARD: validateReward };

async function withOwnedMovement(request, params, action, failure) {
  try {
    const auth = await requireUser(request);
    if (auth.error) return auth.error;

    const id = parsePositiveInt((await params).id);
    if (!id) return jsonError('Movimiento inválido', 400);

    const event = await findStakingEventById(id, auth.userId);
    if (!event) return jsonError('Movimiento no encontrado', 404);

    return await action(event);
  } catch (error) {
    if (error instanceof StakingError) return jsonError(error.message, error.status);
    console.error(failure, error);
    return jsonError(failure, 500);
  }
}

/** PUT /api/staking/[id] — corregir un movimiento (mismo cuerpo que al crearlo) */
export async function PUT(request, { params }) {
  return withOwnedMovement(
    request,
    params,
    async (event) => {
      const body = (await readJsonBody(request)) || {};
      const validation = VALIDATORS[event.eventType]({ ...body, assetTicker: event.assetTicker });
      if (!validation.ok) return validationError(validation);

      await updateStakingEvent(event, validation.data);
      return NextResponse.json({ message: 'Movimiento de staking actualizado' });
    },
    'Error al actualizar el movimiento de staking'
  );
}

/** DELETE /api/staking/[id] — borrar un movimiento (una recompensa se lleva su transacción) */
export async function DELETE(request, { params }) {
  return withOwnedMovement(
    request,
    params,
    async (event) => {
      await deleteStakingEvent(event);
      return NextResponse.json({ message: 'Movimiento de staking borrado' });
    },
    'Error al borrar el movimiento de staking'
  );
}
