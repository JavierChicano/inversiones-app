# Reloj de la app (Cloudflare Worker)

Un Worker de Cloudflare con un cron que llama, a su hora, a los endpoints `/api/cronjobs/*` de la app en Vercel. Sustituye al `schedule` de GitHub Actions, que no garantiza la cadencia (en diciembre de 2026 lanzaba unas 2 ejecuciones al día en lugar de 72).

La lógica sigue en la app: el Worker solo hace la llamada HTTP con el `CRON_SECRET`.

## Qué lanza y cuándo

El Worker se despierta cada 5 minutos (hora UTC) y decide qué llamar en `src/schedule.js`:

| Tarea | Endpoint | Cuándo |
| --- | --- | --- |
| Refresco de precios | `POST /api/cronjobs/refresh-assets` | En cada ejecución (:00, :05, :10...) |
| Snapshot de cartera | `POST /api/cronjobs/snapshot` | En la de en punto, después de los precios |
| Backup de la base de datos | `POST /api/cronjobs/backup-db` | El día 1 a las 03:00 UTC, después de las otras dos |

- Las tareas van una detrás de otra; si una falla, las siguientes se lanzan igualmente.
- El snapshot y el backup se reintentan una vez ante un fallo pasajero (red, tiempo agotado o error 5xx).
- Si alguna tarea acaba fallando, la ejecución queda marcada como fallida en Cloudflare.

## Ficheros

| Fichero | Qué es |
| --- | --- |
| `wrangler.jsonc` | Configuración del Worker: nombre, cron y registro de ejecuciones. |
| `package.json` | Sin dependencias. Hace de esta carpeta un proyecto propio: sin él, la compilación de Cloudflare instala las dependencias de la app de Next de la raíz y `bun run build` lanza su `next build`. |
| `src/index.js` | Punto de entrada: el manejador `scheduled` que invoca el cron. |
| `src/schedule.js` | Qué tareas tocan en cada ejecución y cómo se llaman (con tests en `tests/unit/cronWorker.test.js`). |
| `.dev.vars.example` | Plantilla de los secretos para pruebas en local. |

## Desplegar

El Worker `inversiones-app` de Cloudflare está conectado a este repositorio (Workers Builds): cada push a `master` lo vuelve a desplegar. Sirve el plan gratuito.

### Configuración de compilación (panel del Worker → *Settings* → *Build*)

| Ajuste | Valor |
| --- | --- |
| Directorio raíz | `/cloudflare/cron-worker` |
| Comando de compilación | vacío (no hay nada que compilar; Wrangler empaqueta el código). Si se deja `bun run build`, ejecuta el script de `package.json`, que no hace nada |
| Comando de implementación | `npx wrangler deploy` |
| Variables de compilación | ninguna (no llegan al Worker en ejecución) |
| Rutas de inspección (*build watch paths*), opcional | incluir `cloudflare/cron-worker/*`, para no redesplegar con cada push de la app |

El nombre del Worker en Cloudflare debe coincidir con el `name` de `wrangler.jsonc`; si no, la compilación falla.

### Secretos (panel del Worker → *Settings* → *Variables and Secrets*)

Se añaden con tipo **Secret** y se guardan con *Deploy*:

| Nombre | Valor |
| --- | --- |
| `VERCEL_URL` | Dirección de producción de la app, p. ej. `https://mi-app.vercel.app` |
| `CRON_SECRET` | El mismo valor que `CRON_SECRET` en Vercel |

`VERCEL_URL` debe ser la dirección final de la app, sin barra al final y sin redirecciones: si redirige a otro dominio, el Worker falla y dice cuál poner.

Los secretos se conservan entre despliegues. Un cambio en el cron puede tardar hasta 15 minutos en propagarse.

### A mano, sin la conexión con GitHub

```bash
cd cloudflare/cron-worker
npx wrangler login                    # abre el navegador
npx wrangler deploy
npx wrangler secret put VERCEL_URL    # los pide por teclado; no quedan en el historial
npx wrangler secret put CRON_SECRET
```

## Comprobar que funciona

- **Historial**: en el panel de Cloudflare, *Workers & Pages* → `inversiones-app` → *Settings* → *Trigger Events* → *View events* (las últimas 100 ejecuciones; con un Worker recién creado pueden tardar hasta 30 minutos en aparecer). El registro detallado se conserva 7 días en la pestaña de logs.
- **En directo**: `npx wrangler tail` muestra el registro de la siguiente ejecución (cada 5 minutos).
- **En la app**: los precios y la gráfica de progresión vuelven a moverse con la cadencia esperada.

### Lanzar una tarea a mano

Cloudflare no ofrece un botón para disparar el cron de un Worker en producción. A mano:

- **Precios**: botón *Actualizar* del dashboard de la app.
- **Backup**: en GitHub, *Actions* → *Backup de la base de datos (manual)* → *Run workflow*.
- **Snapshot**: no suele hacer falta (hay uno cada hora). Si se necesita, `curl -X POST <dirección de la app>/api/cronjobs/snapshot -H "Authorization: Bearer <CRON_SECRET>"`.

## Probar en local

```bash
cp .dev.vars.example .dev.vars   # y poner VERCEL_URL (p. ej. la de `next dev`) y CRON_SECRET
npx wrangler dev --test-scheduled

# En otra terminal: simular una ejecución (la de en punto, con snapshot)
curl "http://localhost:8787/cdn-cgi/local/scheduled?cron=*/5+*+*+*+*&time=1796997600000"
```

`time` es el instante programado en milisegundos; sin él se usa la hora actual.

## Límites del plan gratuito

| Límite | Plan gratuito | Uso de este Worker |
| --- | --- | --- |
| Crons por cuenta | 5 | 1 |
| Peticiones al día | 100.000 | 288 ejecuciones del cron |
| CPU por ejecución | 10 ms (la espera de red no cuenta) | Unos pocos ms |
| Duración por ejecución | 15 minutos | Segundos |
| Llamadas salientes por ejecución | 50 | 3 como mucho (más reintentos) |

En el plan gratuito, al llegar a un límite las ejecuciones fallan; no se cobra el exceso.
