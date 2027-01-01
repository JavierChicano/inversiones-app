# Dashboard de Inversiones

Aplicación Next.js (App Router) para registrar operaciones de acciones y criptomonedas, cambios de divisa EUR⇄USD, posiciones de staking y operativa apalancada (CFD / margen), y ver el rendimiento de la cartera (valor actual, P&L realizado, análisis de ventas, progresión histórica, informes).

## Stack

- **Next.js 16** + React 19, Tailwind CSS 4, ECharts (build reducido en `lib/charts/echarts.js`).
- **Turso / libsql** con **Drizzle ORM**. Esquema en `lib/db/schema.js`, migraciones SQL en `drizzle/`.
- Autenticación propia con JWT (cookie `auth_token` para el proxy de `/dashboard`, cabecera `Authorization: Bearer` para la API) y contraseñas con scrypt.
- Cabeceras de seguridad: las generales en `next.config.mjs` y la Content-Security-Policy de las páginas en `proxy.js`, con un nonce por petición (`lib/security/csp.js`). Por el nonce, todas las páginas se renderizan en cada petición; un script de terceros nuevo no se ejecutará si no lo carga un script propio o no lleva ese nonce.
- Precios externos: Alpaca (acciones y cripto) y Twelve Data (tipo de cambio EUR/USD). Si Alpaca falla o no cubre un activo, hacen de respaldo Twelve Data (acciones) y CoinGecko (cripto); cuando el fallo se repite, la cabecera del panel avisa con "Usando el sistema de respaldo". Detalle en `lib/services/README.md`.
- Horarios y festivos de mercado (reloj de la página de inicio y barra de navegación): calculados por reglas para cualquier año en `lib/utils/marketHolidays.js`; para Londres y Tokio se leen además las listas oficiales (GOV.UK y Oficina del Gabinete de Japón) vía `/api/markets/holidays`, que recogen los festivos extraordinarios.
- Cron jobs: un Worker de Cloudflare (`cloudflare/cron-worker`) llama a su hora a los endpoints de `/api/cronjobs/*` en Vercel (refresco de precios cada 5 minutos, snapshot cada hora, backup mensual a Cloudflare R2). En GitHub Actions quedan la CI (lint y tests en cada push) y dos workflows manuales: lanzar un backup y restaurar uno.

## Puesta en marcha

```bash
bun install
cp .env.example .env   # o crea .env con las variables de abajo
bun run dev
```

Variables de entorno:

| Variable | Uso |
| --- | --- |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Base de datos (en local puede usarse `file:local.db` sin token) |
| `JWT_SECRET` | Firma de los tokens de sesión (obligatoria en producción) |
| `ALPACA_API_KEY`, `ALPACA_API_SECRET` | Precios de acciones y cripto (cuenta gratuita "paper" de Alpaca). Sin ellas los precios salen del respaldo y el panel lo avisa |
| `TWELVE_DATA_API_KEY` | Tipo de cambio EUR/USD y respaldo de acciones |
| `TWELVE_DATA_CREDITS_PER_MINUTE` | Opcional. Créditos por minuto del plan de Twelve Data (por defecto 8, el plan gratuito) |
| `REGISTRATION_DISABLED` | Opcional. Con `true` no se admiten cuentas nuevas |
| `SIMULATION_OWNER_EMAIL` | Opcional. Email de la única cuenta que ve «Simulación IA» (`/simulacion`). Sin ella, la sección no existe para nadie |
| `COINGECKO_API_URL` | Opcional, por defecto la API pública de CoinGecko (respaldo de cripto y nombre al dar de alta una) |
| `CRON_SECRET` | Autoriza las llamadas de los cron jobs (el mismo valor va como secreto en el Worker de Cloudflare y en GitHub) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Backups en Cloudflare R2 (ver `scripts/db/README.md`) |

Requisitos: **Node.js 26** (LTS; versión indicada en `.node-version`) y **Bun 1.2+**. Next.js 16 funciona con Node ≥ 20.9; en Vercel el proyecto corre con la versión por defecto de la plataforma (24.x), ya que Vercel Functions aún no ofrece Node 26.

> En Windows `next build` falla por permisos de symlink (error 1314); valida los cambios con `bun run dev`. En Vercel el build funciona.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `bun run dev` | Servidor de desarrollo |
| `bun run lint` | ESLint (config de Next + React Hooks) |
| `bun test` | Suite de tests (unitarios, servicios y rutas de la API) |
| `bun run test:watch` | Tests en modo watch |
| `bun run check` | Lint + tests (lo mismo que ejecuta la CI) |
| `bun run db:dump` / `bun run db:restore` | Backup y restauración de la base de datos |
| `npx drizzle-kit migrate` | Aplica las migraciones pendientes de `drizzle/` |

## Tests

Los tests corren con `bun test` y **no tocan Turso**: `tests/setup.js` (cargado vía `bunfig.toml`) crea una base de datos libsql en un fichero temporal, aplica todas las migraciones reales de `drizzle/` y fija secretos de prueba. Esto valida también que la cadena de migraciones es correcta.

- `tests/unit/` — lógica pura: motor de cartera (`lib/utils/portfolio.js`), métricas de divisas, disciplina de aportación, festivos y horario de mercado, formateadores, validadores, contraseñas/JWT, generador de dumps y el proxy.
- `tests/services/` — servicios de precios con `fetch` simulado (sin red) y el refresco de assets contra la BD local.
- `tests/api/` — cada ruta de `app/api/**` invocada directamente (auth, propiedad de los datos, validaciones, cálculos y cron jobs).

Las llamadas a proveedores externos se simulan con `tests/helpers/fetchMock.js`; los helpers de BD y HTTP están en `tests/helpers/`.

## Estructura

```
app/api/            Rutas de la API (handlers finos: auth → validación → repositorio/servicio)
app/dashboard/      Páginas del panel (client components)
components/         UI (tablas, gráficos, modales)
context/            Auth, caché en memoria y modo privacidad
lib/api/            Helpers HTTP (lectura de JSON, respuestas de error)
lib/auth/           JWT, cookies, contraseñas y extracción del usuario de la petición
lib/db/             Cliente, esquema Drizzle y generador de dumps
lib/repository/     Acceso a datos por entidad
lib/services/       Proveedores de precios, refresco de assets, festivos oficiales, backups
lib/simulation/     «Simulación IA»: reglas, calendario semanal, lectura de respuestas, resultados y prompt
lib/utils/          Cálculo puro: cartera, divisas, aportaciones, mercado, formateo
lib/validation/     Validadores de entrada compartidos por las rutas
drizzle/            Migraciones SQL (una carpeta por migración)
scripts/db/         Dump/restore manual
tests/              Suite de tests (bun test)
```

## Decisiones de cálculo

- Todas las operaciones se guardan en **USD**; el EUR se obtiene con el tipo `EURUSD` de la tabla `assets`.
- Las ventas consumen lotes por **menor coste primero** (a igual precio, el más antiguo) y prorratean las comisiones de compra. Las recompensas de staking son lotes a coste 0, pero no entran en la cartera hasta que se recogen, al retirar algo de ese staking (una parte o todo): mientras tanto solo figuran en la sección de staking, sin fila en transacciones, sin contar en la posición ni en su valor y sin que ninguna venta se las lleve. El mismo motor (`lib/utils/portfolio.js`) alimenta el dashboard, el análisis de posiciones cerradas y los snapshots del cron, así que los tres son coherentes.
- El **APY real** de un staking es el que, aplicado con interés compuesto a lo que hubo dentro cada día, habría dado justo las recompensas recibidas: se mide sobre lo puesto, como el APY que anuncia el bróker, y no cambia según cuándo se apunten las recompensas.
- Las posiciones apalancadas (`lib/utils/leverage.js`) no entran en la cartera al contado: exposición = garantía × multiplicador, cantidad = exposición / precio de entrada, P&L bruto según dirección (largo/corto), comisiones = apertura + cierre + swap × noches, ROI neto sobre la garantía y precio de liquidación al 50 % de la garantía. Una liquidación fija la pérdida bruta en ese 50 %.
- «Simulación IA» (`lib/simulation/`) es independiente de la cartera: cada modelo empieza con 1.000 $ ficticios e invierte cada semana lo que tenga. Lo nuevo se compra en la apertura de la primera sesión de la semana o, si el modelo fija un precio de entrada, cuando el mercado llega a él (si no llega, ese dinero no se invierte); el stop y el objetivo se ejecutan (se vende a ese precio y el dinero queda sin invertir hasta la semana siguiente). Al cierre de la última sesión no se vende nada: lo abierto se valora a ese cierre y, al empezar la semana siguiente, se vende lo que el modelo no repite (lo que repite en la misma dirección sigue abierto, sin comisiones y con su precio de cierre). La comisión se paga sobre lo que de verdad se compra o se vende y en la semana en que se hace, así que una semana liquidada ya no cambia. Cuentan los dividendos (se piden a Alpaca con las barras y se guardan en ellas): los cobra el largo que tenía la posición la víspera y los paga el corto. Junto a cada partida se juega la misma sin ninguna orden, para medir lo que suman o restan los precios de entrada, stops y objetivos. Cada respuesta puede traer unas notas que el modelo se deja para la semana siguiente: vuelven en su prompt, con sus últimas semanas contadas apuesta a apuesta (tesis, órdenes, día de entrada y de salida, y cómo habría acabado sin la orden que la cerró). Se compara con el S&P 500 y con la cartera real de la cuenta (su rendimiento de cada semana, en %, aplicado a los mismos 1.000 $; `lib/simulation/owner.js`). Los precios salen de las barras diarias de Alpaca; cuando el resultado de una apuesta depende del orden en que se alcanzaron dos precios el mismo día (su stop y su objetivo, o su objetivo el día en que entra), se pide además el detalle por minutos de esa sesión y se guarda con ellas. Todo lo demás (porcentajes, capital, clasificación, curva) se calcula al leer.
- `exchangeRate` en cambios de divisa es siempre "unidades de la divisa destino por 1 unidad de la divisa origen".
- El refresco de precios nunca sobrescribe un precio con `0`: si un proveedor falla, se conserva el valor anterior.
