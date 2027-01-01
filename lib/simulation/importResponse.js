/**
 * Lee la respuesta de un modelo (el JSON que pide el prompt) y la convierte en apuestas.
 *
 * El texto llega pegado desde un chat, así que se tolera lo que suele acompañar al JSON: el bloque
 * de código con sus tres comillas, una frase antes o después, comas decimales o el ticker en
 * minúsculas. El número de apuestas lo decide el modelo. Lo que no se tolera es nada que cambie el
 * sentido de la apuesta: si falta un campo o los pesos no suman 100, la respuesta se rechaza entera
 * y se dice todo lo que falla de una vez.
 */

import {
  DIRECTIONS,
  MAX_BETS,
  MAX_MODEL_EFFORT_LENGTH,
  MAX_MODEL_VERSION_LENGTH,
  MAX_NOTES_LENGTH,
  MAX_RESPONSE_LENGTH,
  MAX_THESIS_LENGTH,
  MIN_BETS,
  WEIGHT_TOLERANCE,
} from './rules.js';

/** Símbolos de acciones y ETF de EE. UU. tal como los admite Alpaca: letras y puntos (BRK.B) */
const STOCK_SYMBOL = /^[A-Z][A-Z.]{0,14}$/;

const DIRECTION_WORDS = {
  LARGO: DIRECTIONS.LONG,
  LONG: DIRECTIONS.LONG,
  COMPRA: DIRECTIONS.LONG,
  CORTO: DIRECTIONS.SHORT,
  SHORT: DIRECTIONS.SHORT,
  VENTA: DIRECTIONS.SHORT,
};

/** Primer objeto JSON del texto: el de un bloque de código si lo hay; si no, de la primera llave a la última */
function extractJson(text) {
  const candidates = [];
  for (const match of text.matchAll(/```[a-zA-Z]*\s*([\s\S]*?)```/g)) candidates.push(match[1]);

  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(text.slice(first, last + 1));

  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate.trim());
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {
      // No era JSON: se prueba el siguiente candidato
    }
  }
  return null;
}

/** Número de un campo: admite 12.5, "12,5", "12.5 %" o "$190"; null si no hay número */
function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[%$€\s]/g, '').replace(',', '.');
  if (cleaned === '') return null;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
}

/** Precio opcional: null si viene vacío; `undefined` si viene algo que no es un precio válido */
function toOptionalPrice(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = toNumber(value);
  return number !== null && number > 0 && number < 1e9 ? number : undefined;
}

/** BRK-B y BRK/B son la misma acción que BRK.B, que es como la escribe Alpaca */
function normalizeTicker(value) {
  if (typeof value !== 'string') return '';
  const ticker = value.trim().toUpperCase().replace(/^\$/, '').replace(/[-/]/g, '.');
  return STOCK_SYMBOL.test(ticker) ? ticker : '';
}

function readBet(raw, index, errors) {
  const label = `Apuesta ${index + 1}`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push(`${label}: no es un objeto con sus campos.`);
    return null;
  }

  const ticker = normalizeTicker(raw.ticker);
  if (!ticker) errors.push(`${label}: «ticker» no es un símbolo de acción o ETF de EE. UU. (${JSON.stringify(raw.ticker ?? null)}).`);
  const name = ticker || label;

  const direction = DIRECTION_WORDS[String(raw.direccion ?? raw.direction ?? '').trim().toUpperCase()] ?? null;
  if (!direction) errors.push(`${name}: «direccion» debe ser LARGO o CORTO.`);

  const weight = toNumber(raw.peso ?? raw.weight);
  if (weight === null || weight <= 0 || weight > 100) errors.push(`${name}: «peso» debe ser un porcentaje mayor que 0 y hasta 100.`);

  const conviction = toNumber(raw.conviccion ?? raw.conviction);
  if (conviction === null || !Number.isInteger(conviction) || conviction < 1 || conviction > 10) {
    errors.push(`${name}: «conviccion» debe ser un entero de 1 a 10.`);
  }

  const entryLimit = toOptionalPrice(raw.entrada ?? raw.entry);
  if (entryLimit === undefined) errors.push(`${name}: «entrada» debe ser un precio en dólares o null.`);
  const target = toOptionalPrice(raw.objetivo ?? raw.target);
  if (target === undefined) errors.push(`${name}: «objetivo» debe ser un precio en dólares o null.`);
  const stop = toOptionalPrice(raw.stop);
  if (stop === undefined) errors.push(`${name}: «stop» debe ser un precio en dólares o null.`);

  // Los tres precios, los que haya, deben ir en orden: stop, entrada y objetivo en un largo; al revés en un corto
  if (direction) {
    const isLong = direction === DIRECTIONS.LONG;
    const inOrder = (lower, upper) => !lower || !upper || (isLong ? lower < upper : lower > upper);
    const word = isLong ? ['LARGO', 'por encima'] : ['CORTO', 'por debajo'];
    if (!inOrder(stop, target)) errors.push(`${name}: en un ${word[0]} el objetivo debe quedar ${word[1]} del stop.`);
    if (!inOrder(stop, entryLimit)) errors.push(`${name}: en un ${word[0]} la entrada debe quedar ${word[1]} del stop.`);
    if (!inOrder(entryLimit, target)) errors.push(`${name}: en un ${word[0]} el objetivo debe quedar ${word[1]} de la entrada.`);
  }

  const thesis = typeof raw.tesis === 'string' ? raw.tesis.trim() : typeof raw.thesis === 'string' ? raw.thesis.trim() : '';
  if (!thesis) errors.push(`${name}: falta la «tesis».`);

  return {
    ticker,
    direction,
    weight,
    conviction,
    entryLimit: entryLimit ?? null,
    target: target ?? null,
    stop: stop ?? null,
    thesis: thesis.slice(0, MAX_THESIS_LENGTH),
  };
}

/** Formas de decir «no tengo» que escriben los modelos en un campo opcional de texto */
const EMPTY_WORDS = new Set(['null', 'none', 'ninguno', 'ninguna', 'n/a', 'na', 'no aplica', 'no', '-', '–', '—']);

/** Texto opcional de la cabecera (modelo, esfuerzo): recortado, o null si falta o dice que no hay */
function toOptionalText(value, maxLength) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (text === '' || EMPTY_WORDS.has(text.toLowerCase())) return null;
  return text.slice(0, maxLength);
}

/**
 * @param {string} text - respuesta del modelo tal como se copia del chat
 * @returns {{ ok: true, data: { modelVersion: string|null, modelEffort: string|null, notes: string|null, bets: Array<{ ticker: string,
 *   direction: 'LONG'|'SHORT', weight: number, conviction: number, entryLimit: number|null, target: number|null,
 *   stop: number|null, thesis: string }> } } | { ok: false, errors: string[] }}
 */
export function parseModelResponse(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: false, errors: ['Pega la respuesta del modelo.'] };
  }
  if (text.length > MAX_RESPONSE_LENGTH) {
    return { ok: false, errors: [`La respuesta es demasiado larga (más de ${MAX_RESPONSE_LENGTH.toLocaleString('es-ES')} caracteres). Pega solo el bloque JSON.`] };
  }

  const json = extractJson(text);
  if (!json) {
    return { ok: false, errors: ['No encuentro un JSON válido en el texto. Copia el bloque de código completo de la respuesta.'] };
  }

  const rawBets = json.apuestas ?? json.bets;
  if (!Array.isArray(rawBets)) {
    return { ok: false, errors: ['Falta la lista «apuestas».'] };
  }

  const errors = [];
  if (rawBets.length < MIN_BETS) {
    errors.push('La lista «apuestas» está vacía: debe haber al menos una.');
  } else if (rawBets.length > MAX_BETS) {
    errors.push(`Hay ${rawBets.length} apuestas y la app admite ${MAX_BETS} como máximo.`);
  }

  const bets = rawBets.slice(0, MAX_BETS).map((raw, index) => readBet(raw, index, errors));

  const tickers = bets.filter(Boolean).map((bet) => bet.ticker).filter(Boolean);
  const repeated = [...new Set(tickers.filter((ticker, index) => tickers.indexOf(ticker) !== index))];
  if (repeated.length > 0) errors.push(`Activo repetido: ${repeated.join(', ')}. Cada activo solo puede aparecer una vez.`);

  if (errors.length === 0) {
    const total = bets.reduce((sum, bet) => sum + bet.weight, 0);
    if (Math.abs(total - 100) > WEIGHT_TOLERANCE) {
      errors.push(`Los pesos suman ${Number(total.toFixed(2)).toLocaleString('es-ES')} y deben sumar 100.`);
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    data: {
      modelVersion: toOptionalText(json.modelo ?? json.model, MAX_MODEL_VERSION_LENGTH),
      // El esfuerzo de razonamiento es opcional: no todos los modelos lo tienen ni lo saben decir
      modelEffort: toOptionalText(json.esfuerzo ?? json.effort ?? json.razonamiento, MAX_MODEL_EFFORT_LENGTH),
      // Lo que se deja dicho para la semana siguiente: también opcional, y se recorta si se pasa
      notes: toOptionalText(json.notas ?? json.notes ?? json.nota, MAX_NOTES_LENGTH),
      bets,
    },
  };
}
