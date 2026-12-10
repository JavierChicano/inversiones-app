import { runTasks, tasksFor } from './schedule.js';

/**
 * Worker de Cloudflare que hace de reloj de la app: su cron (wrangler.jsonc) lo despierta cada
 * 20 minutos y él llama a los endpoints `/api/cronjobs/*` de la app en Vercel.
 *
 * Solo tiene manejador `scheduled`: no atiende peticiones HTTP ni tiene dirección pública.
 */
const worker = {
  /**
   * @param {{ cron: string, scheduledTime: number }} controller
   * @param {{ VERCEL_URL: string, CRON_SECRET: string }} env - secretos del Worker
   * @param {{ waitUntil: (promise: Promise<unknown>) => void }} ctx
   */
  async scheduled(controller, env, ctx) {
    const run = execute(controller.scheduledTime, env);
    // Cloudflare anota como resultado de la ejecución el de la promesa pasada a waitUntil
    ctx.waitUntil(run);
    await run;
  },
};

async function execute(scheduledTime, env) {
  const tasks = tasksFor(scheduledTime);
  console.log(`${new Date(scheduledTime).toISOString()} → ${tasks.map((task) => task.name).join(', ')}`);

  const results = await runTasks(tasks, env, { log: (message) => console.log(message) });

  // Con algún fallo se lanza un error: la ejecución queda marcada como fallida en Cloudflare
  const failed = results.filter((result) => !result.ok);
  if (failed.length > 0) {
    throw new Error(failed.map((result) => `${result.name}: ${result.error}`).join(' | '));
  }
}

export default worker;
