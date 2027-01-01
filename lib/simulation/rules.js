/**
 * Reglas de «Simulación IA»: varios modelos de IA apuestan cada semana con dinero ficticio.
 *
 * Todo lo que es una regla del juego está aquí, en un solo sitio. Cambiar el texto del prompt o una
 * regla que el modelo lee obliga a subir PROMPT_VERSION: cada respuesta guarda con qué versión se
 * pidió, para no mezclar resultados de reglas distintas.
 */

/** Participantes. El color es el de su línea y su punto en la pantalla (paleta validada sobre fondo oscuro) */
export const MODELS = [
  { key: 'chatgpt', name: 'ChatGPT', color: '#338ced' },
  { key: 'claude', name: 'Claude', color: '#e76624' },
  { key: 'gemini', name: 'Gemini', color: '#9887ef' },
  { key: 'grok', name: 'Grok', color: '#d28e05' },
];

export const MODEL_KEYS = MODELS.map((model) => model.key);

/** Referencia: el S&P 500 a través de su ETF, con la misma regla de apertura a cierre */
export const BENCHMARK = { ticker: 'SPY', name: 'S&P 500', color: '#a1a1aa' };

/**
 * Segunda referencia: la cartera real de quien lleva la simulación. Se compara por su rendimiento
 * de cada semana (en %), aplicado a una cuenta del mismo tamaño que la de los modelos.
 */
export const OWNER = { key: 'owner', name: 'Tú', color: '#d6409f' };

/** Capital ficticio con el que empieza cada participante (USD). Cada semana invierte lo que tenga */
export const INITIAL_CAPITAL = 1000;

/** Comisión por operación (se paga al entrar y al salir). Se copia en cada ronda al crearla */
export const COMMISSION_RATE = 0.0025;

/**
 * El modelo elige cuántos activos quiere, con uno como mínimo. El máximo no es una regla del juego
 * (el prompt no lo menciona): es un tope técnico para no importar una respuesta disparatada.
 */
export const MIN_BETS = 1;
export const MAX_BETS = 50;

/** Los pesos deben sumar 100; se admite este margen por redondeos del modelo */
export const WEIGHT_TOLERANCE = 0.5;

export const MAX_THESIS_LENGTH = 300;
export const MAX_MODEL_VERSION_LENGTH = 80;
export const MAX_MODEL_EFFORT_LENGTH = 40;

/** «Modelo y modo que elegiste»: lo escribe quien importa la respuesta */
export const MAX_CHOSEN_MODEL_LENGTH = 80;

/** Notas que el modelo se deja para la semana siguiente: es lo único que conserva entre conversaciones */
export const MAX_NOTES_LENGTH = 400;

/** Tope del texto pegado: 50 apuestas con su tesis no llegan a 30.000 caracteres */
export const MAX_RESPONSE_LENGTH = 60_000;

/** Semanas propias que se le enseñan a cada modelo en el prompt */
export const HISTORY_WEEKS_IN_PROMPT = 12;

/**
 * De esas, las más recientes van contadas apuesta a apuesta, con su tesis; las anteriores, en una
 * tabla compacta. Así el prompt no crece sin límite.
 */
export const DETAILED_WEEKS_IN_PROMPT = 4;

/** Notas propias que se le devuelven a cada modelo en el prompt */
export const NOTES_IN_PROMPT = 4;

/** Si entre la primera respuesta importada y la última pasan más horas que estas, se avisa */
export const IMPORT_SPREAD_WARNING_HOURS = 6;

/**
 * v2 (27 dic 2026): el stop se ejecuta, lo que se repite de una semana a otra se mantiene sin
 * vender ni recomprar, y la respuesta declara también el esfuerzo de razonamiento.
 * v3 (27 dic 2026): precio de entrada opcional (orden limitada) y el objetivo también se ejecuta.
 * v4 (27 dic 2026): el orden de las órdenes dentro de un día se resuelve minuto a minuto.
 * v5 (1 ene 2027): la venta paga su comisión cuando se vende (al empezar la semana siguiente, no al
 * cierre), cuentan los dividendos, el historial lleva la tesis de cada apuesta y qué habría pasado
 * sin sus órdenes, y la respuesta incluye unas notas que el modelo se deja para la semana siguiente.
 */
export const PROMPT_VERSION = 'v5';

export const DIRECTIONS = { LONG: 'LONG', SHORT: 'SHORT' };
