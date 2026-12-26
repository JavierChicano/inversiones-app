import { MAX_AMOUNT, fail, isFutureDate, normalizeTicker, ok, toFiniteNumber, toValidDate } from './common.js';

const isBlank = (value) => value === undefined || value === null || value === '';

/** Fecha de un movimiento: obligatoria, válida y no futura */
function readDate(value, label) {
  const date = toValidDate(value);
  if (!date) return { error: `${label} inválida` };
  if (isFutureDate(date)) return { error: `${label} no puede ser futura` };
  return { date };
}

/** Beneficios totales que marca el bróker: opcional, null si no se da */
function readBrokerTotal(value) {
  if (isBlank(value)) return { brokerTotal: null };
  const brokerTotal = toFiniteNumber(value);
  if (brokerTotal === null || brokerTotal < 0 || brokerTotal > MAX_AMOUNT) return { error: 'Los beneficios totales no son válidos' };
  return { brokerTotal };
}

/**
 * Valida un alta. Si la moneda ya tiene un staking abierto, se suma a él.
 */
export function validateNewStakingPosition(body = {}) {
  const assetTicker = normalizeTicker(body.assetTicker);
  const amountStaked = toFiniteNumber(body.amountStaked);
  const manualApy = toFiniteNumber(body.manualApy);
  const lockPeriodDays = isBlank(body.lockPeriodDays) ? 0 : toFiniteNumber(body.lockPeriodDays);

  if (!assetTicker || amountStaked === null || manualApy === null || !body.startDate) {
    return fail('Faltan campos requeridos');
  }

  if (amountStaked <= 0 || manualApy < 0) {
    return fail('Cantidad y APY deben ser valores válidos');
  }

  if (lockPeriodDays === null || lockPeriodDays < 0 || !Number.isInteger(lockPeriodDays)) {
    return fail('El período de bloqueo no puede ser negativo');
  }

  if (amountStaked > MAX_AMOUNT || manualApy > 10000) {
    return fail('Cantidad o APY fuera de rango');
  }

  const { date: startDate, error } = readDate(body.startDate, 'La fecha de inicio');
  if (error) return fail(error === 'La fecha de inicio inválida' ? 'Fecha de inicio inválida' : error);

  // Opcional, para apuntar un staking que ya terminó
  let withdrawnDate = null;
  if (!isBlank(body.withdrawnDate)) {
    const withdrawn = readDate(body.withdrawnDate, 'La fecha de retirada');
    if (withdrawn.error) return fail(withdrawn.error);
    if (withdrawn.date < startDate) return fail('La fecha de retirada no puede ser anterior al alta');
    withdrawnDate = withdrawn.date;
  }

  return ok({ assetTicker, amountStaked, manualApy, lockPeriodDays, startDate, withdrawnDate });
}

/**
 * Valida una retirada: una cantidad, o `all: true` para todo lo que hubiera en esa fecha. Con
 * `brokerTotal` se apunta a la vez la recompensa que falte.
 */
export function validateUnstake(body = {}) {
  const assetTicker = normalizeTicker(body.assetTicker);
  if (!assetTicker || !body.date) return fail('Faltan campos requeridos');

  const all = body.all === true;
  const amount = all ? 0 : toFiniteNumber(body.amount);
  if (!all && (amount === null || amount <= 0)) return fail('La cantidad a retirar debe ser mayor que 0');
  if (amount > MAX_AMOUNT) return fail('Cantidad fuera de rango');

  const { date, error } = readDate(body.date, 'La fecha');
  if (error) return fail(error);

  const { brokerTotal, error: totalError } = readBrokerTotal(body.brokerTotal);
  if (totalError) return fail(totalError);

  return ok({ assetTicker, all, amount, date, brokerTotal });
}

/**
 * Valida una recompensa. Se puede dar de tres formas: `amount` (lo recibido), `brokerTotal` (el
 * total acumulado que marca el bróker, del que se resta lo ya apuntado) o `none: true` (no hubo).
 */
export function validateReward(body = {}) {
  const assetTicker = normalizeTicker(body.assetTicker);
  if (!assetTicker || !body.date) return fail('Faltan campos requeridos');

  const { date, error } = readDate(body.date, 'La fecha');
  if (error) return fail(error);

  if (body.none === true) return ok({ assetTicker, date, amount: 0, brokerTotal: null });

  const usesTotal = !isBlank(body.brokerTotal);
  const value = toFiniteNumber(usesTotal ? body.brokerTotal : body.amount);
  if (value === null || value <= 0) return fail('La recompensa debe ser mayor que 0');
  if (value > MAX_AMOUNT) return fail('Cantidad fuera de rango');

  return ok({ assetTicker, date, amount: usesTotal ? null : value, brokerTotal: usesTotal ? value : null });
}

/**
 * Lo que una venta dice sobre el staking: cuánto se ha sacado para venderla y, si se vende algo
 * más de lo que constaba en cartera, la recompensa que lo explica. Con `brokerTotal` la recompensa
 * se calcula restando lo ya apuntado.
 * @returns {{ ok: true, data: { withdraw: 'NONE'|'ALL'|'AMOUNT', amount: number, reward: number, brokerTotal: number|null } }}
 */
export function validateSaleStaking(staking) {
  if (isBlank(staking)) return ok({ withdraw: 'NONE', amount: 0, reward: 0, brokerTotal: null });

  const withdraw = staking.withdraw ?? 'NONE';
  if (!['NONE', 'ALL', 'AMOUNT'].includes(withdraw)) return fail('Retirada de staking inválida');

  const amount = withdraw === 'AMOUNT' ? toFiniteNumber(staking.amount) : 0;
  if (withdraw === 'AMOUNT' && (amount === null || amount <= 0 || amount > MAX_AMOUNT)) {
    return fail('La cantidad a retirar del staking debe ser mayor que 0');
  }

  const reward = isBlank(staking.reward) ? 0 : toFiniteNumber(staking.reward);
  if (reward === null || reward < 0 || reward > MAX_AMOUNT) return fail('Recompensa de staking inválida');

  const { brokerTotal, error } = readBrokerTotal(staking.brokerTotal);
  if (error) return fail(error);

  return ok({ withdraw, amount, reward, brokerTotal });
}
