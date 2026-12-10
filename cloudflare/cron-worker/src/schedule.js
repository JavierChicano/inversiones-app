/**
 * Qué tareas tocan en cada ejecución del Worker y cómo se lanzan.
 *
 * El Worker tiene un único cron (cada 20 minutos, ver wrangler.jsonc). En cada ejecución decide
 * aquí, por la hora UTC programada, qué endpoints de la app llama y en qué orden:
 *  - siempre, el refresco de precios;
 *  - en la primera ejecución de cada hora, además, el snapshot (después de los precios, para que
 *    la foto se haga con datos recién actualizados);
 *  - el día 1 de cada mes a las 03:00 UTC, además, el backup de la base de datos.
 *
 * La lógica vive en la app (Vercel): el Worker solo hace las llamadas, igual que antes los
 * workflows de GitHub Actions.
 */

/** Minutos entre ejecuciones del cron; debe coincidir con wrangler.jsonc */
export const CRON_INTERVAL_MINUTES = 20;

/**
 * `retries`: reintentos ante un fallo pasajero (red, tiempo agotado o error 5xx). El refresco no
 * reintenta: vuelve a ejecutarse a los 20 minutos y cada llamada gasta cupo de los proveedores.
 */
export const TASKS = {
  refreshAssets: { name: 'refresh-assets', path: '/api/cronjobs/refresh-assets', retries: 0 },
  snapshot: { name: 'snapshot', path: '/api/cronjobs/snapshot', retries: 1 },
  backup: { name: 'backup-db', path: '/api/cronjobs/backup-db', retries: 1 },
};

const BACKUP_DAY_OF_MONTH = 1;
const BACKUP_HOUR_UTC = 3;

/** Los endpoints tienen 60 s de margen en Vercel (`maxDuration`); se espera algo más */
const REQUEST_TIMEOUT_MS = 75_000;
const RETRY_DELAY_MS = 10_000;

/**
 * Tareas que corresponden a una ejecución, en el orden en que deben lanzarse.
 * @param {number} scheduledTime - instante programado de la ejecución, en ms desde epoch
 * @returns {Array<{ name: string, path: string, retries: number }>}
 */
export function tasksFor(scheduledTime) {
  const date = new Date(scheduledTime);
  // Primera ejecución de la hora. Se mira el tramo y no el minuto exacto por si llega con retraso.
  const isFirstRunOfHour = date.getUTCMinutes() < CRON_INTERVAL_MINUTES;

  const tasks = [TASKS.refreshAssets];
  if (isFirstRunOfHour) tasks.push(TASKS.snapshot);
  if (isFirstRunOfHour && date.getUTCHours() === BACKUP_HOUR_UTC && date.getUTCDate() === BACKUP_DAY_OF_MONTH) {
    tasks.push(TASKS.backup);
  }
  return tasks;
}

/** Error de una llamada; `retryable` indica si tiene sentido volver a intentarlo */
class TaskError extends Error {
  constructor(message, retryable) {
    super(message);
    this.name = 'TaskError';
    this.retryable = retryable;
  }
}

async function callEndpoint(task, env, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(new URL(task.path, env.VERCEL_URL), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.CRON_SECRET}`,
        'Content-Type': 'application/json',
        'User-Agent': 'cron-worker',
      },
      body: '{}',
      // Un redirect convertiría el POST en GET y perdería la cabecera: mejor fallar y avisar
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error?.name === 'TimeoutError' ? `sin respuesta en ${REQUEST_TIMEOUT_MS / 1000} s` : error?.message;
    throw new TaskError(`no se pudo llamar al endpoint (${reason})`, true);
  }

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location') ?? 'otra dirección';
    throw new TaskError(`VERCEL_URL redirige a ${location}: pon en VERCEL_URL la dirección final`, false);
  }

  if (!response.ok) {
    const body = (await response.text().catch(() => '')).slice(0, 300);
    // 401/403/404 son de configuración (secreto o dirección): repetir no los arregla
    throw new TaskError(`HTTP ${response.status}${body ? ` · ${body}` : ''}`, response.status >= 500);
  }

  // Se consume el cuerpo para liberar la conexión; no hace falta su contenido
  await response.text().catch(() => '');
  return response.status;
}

/**
 * Lanza las tareas una detrás de otra. Un fallo en una no impide las siguientes.
 * @param {Array<{ name: string, path: string, retries: number }>} tasks
 * @param {{ VERCEL_URL: string, CRON_SECRET: string }} env
 * @param {object} [options]
 * @param {typeof fetch} [options.fetch]
 * @param {(ms: number) => Promise<void>} [options.wait]
 * @param {(message: string) => void} [options.log]
 * @returns {Promise<Array<{ name: string, ok: boolean, status?: number, error?: string, attempts: number, ms: number }>>}
 */
export async function runTasks(tasks, env, options = {}) {
  const fetchImpl = options.fetch ?? fetch;
  const wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const log = options.log ?? (() => {});

  if (!env?.VERCEL_URL || !env?.CRON_SECRET) {
    throw new Error('Faltan los secretos VERCEL_URL o CRON_SECRET (Settings → Variables and Secrets del Worker)');
  }

  const results = [];

  for (const task of tasks) {
    const startedAt = Date.now();
    let attempts = 0;
    let outcome;

    while (!outcome) {
      attempts += 1;
      try {
        const status = await callEndpoint(task, env, fetchImpl);
        outcome = { ok: true, status };
      } catch (error) {
        const canRetry = error instanceof TaskError && error.retryable && attempts <= task.retries;
        if (canRetry) {
          log(`${task.name}: intento ${attempts} fallido (${error.message}); se reintenta`);
          await wait(RETRY_DELAY_MS);
        } else {
          outcome = { ok: false, error: error?.message ?? String(error) };
        }
      }
    }

    const result = { name: task.name, ...outcome, attempts, ms: Date.now() - startedAt };
    log(`${task.name}: ${result.ok ? `HTTP ${result.status}` : `ERROR ${result.error}`} en ${result.ms} ms`);
    results.push(result);
  }

  return results;
}
