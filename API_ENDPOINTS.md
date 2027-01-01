# API Endpoints

Todas las rutas (salvo auth, cron y `/api/markets/holidays`) exigen `Authorization: Bearer <JWT>`. Un token ausente o inválido devuelve `401`; también uno revocado al cerrar sesión, uno anterior al último cambio de contraseña o el de un usuario que ya no existe. Las entradas se validan en `lib/validation/*` y los errores de validación devuelven `400` con `{ error }`. Cuando se agota un cupo de intentos la respuesta es `429` con cabecera `Retry-After`.

## Autenticación

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Registro. Body `{ email, password, name? }`. Devuelve token y fija la cookie `auth_token`. `409` si el email existe. `403` si `REGISTRATION_DISABLED=true`. Cupo: 5 altas por hora e IP. |
| `POST` | `/api/auth/login` | Login. Body `{ email, password }`. Migra hashes antiguos a scrypt de forma transparente. Cupos de intentos cada 15 min: 10 por pareja IP + email (el que frena la fuerza bruta), 30 por IP y 100 por email sumando todas las IP. El intento se anota antes de comprobar la contraseña, así que una ráfaga simultánea no se salta el cupo; un acierto no cuenta y borra el historial de esa IP con ese email. |
| `POST` | `/api/auth/logout` | Borra la cookie de sesión y revoca el token enviado (cabecera `Authorization` y/o cookie): deja de ser válido aunque exista una copia. |
| `GET` / `POST` | `/api/auth/verify` | Verifica el token (cabecera o body `{ token }`) y devuelve el usuario (`id, email, name, currencyPreference, navbarMarkets`, igual que registro y login). El `GET`, si el token es válido y la cookie de sesión falta o es distinta, la vuelve a fijar con ese token. |
| `POST` | `/api/auth/change-password` | Body `{ currentPassword, newPassword, confirmPassword }`. Invalida todos los tokens anteriores y devuelve `{ token }` nuevo (también renueva la cookie). Cupo: 5 contraseñas actuales incorrectas cada 15 min. |

## Dashboard y análisis

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/dashboard/stats` | Estadísticas, distribución por activo (con lotes abiertos; `hasPrice: false` si el activo aún no tiene precio, en cuyo caso se valora a coste), progresión de snapshots (cada punto con `realizedGain`, el P&L realizado acumulado hasta su fecha) y transacciones del rango. Incluye `leverage` con el resumen de la operativa apalancada en USD y EUR, y `stats.real`: beneficio y ROI sobre los euros puestos de verdad (`profit`, `currency`, `contributed`, `capital`, `current`, `roi` y `annualRoi`, la rentabilidad anual según el tiempo que lleva puesto cada euro). Query: `startDate`, `endDate`, `maxSnapshots` (puntos de la progresión, equidistantes en el tiempo y con los extremos; sin él, todos), `onlyProgression=1`. |
| `GET` | `/api/analytics/closed-positions` | Análisis de ventas por ticker (EUR), progresión de ganancias y métricas globales. Los cierres apalancados se funden en la fila de su ticker (garantía como invertido y P&L neto como resultado; cada operación lleva `leveraged: true` y la fila `leveragedTrades`) y las métricas desglosan `metrics.spot` y `metrics.leverage`. |
| `GET` | `/api/profile/contributions` | Disciplina de aportación mensual (desde cambios de divisa; si no hay, desde transacciones). |
| `PATCH` | `/api/profile/preferences` | Body `{ navbarMarkets }`: ids de los mercados que el usuario ve en la barra de navegación (`[]` = ninguno) o `null` para todos. Un id desconocido devuelve `400`. Devuelve `{ user }` con el mismo formato que el login. |

## Mercados

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/markets/holidays` | **Pública.** Listas oficiales de festivos para los calendarios que tienen fuente: Londres (`lse`, GOV.UK) y Tokio (`tse`, Oficina del Gabinete de Japón). Devuelve `{ calendars: { lse, tse }, updatedAt }`, cada calendario como `{ years, dates }` o `null` si su fuente falló. El cliente las combina con los festivos calculados por reglas (`lib/utils/marketHolidays.js`). Cacheada 12 h en memoria y en la CDN (10 min si alguna fuente falla). |

## Transacciones

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/transactions` | Todas las transacciones del usuario (más recientes primero). Query opcional: `ticker`, `type`, `startDate`, `endDate`, `limit`, `offset`. Sin `limit` devuelve todas. Incluye `total`. Cada venta lleva lo ganado o perdido con ella (`gainLoss`, en USD, y `roi`, en %). Las recompensas de staking no aparecen hasta que se recogen, al retirar algo de ese staking. |
| `POST` | `/api/transactions` | Body `{ ticker, type: BUY\|SELL, assetType?: STOCK\|CRYPTO, quantity, pricePerUnit, fees?, date }`. Crea el asset si no existe (y lo reactiva si estaba inactivo). Una venta mayor que lo que hay en cartera en su fecha devuelve `400`. En una venta, `staking: { withdraw: NONE\|ALL\|AMOUNT, amount?, reward?, brokerTotal? }` dice lo sacado del staking y la recompensa: la cantidad, o el total del bróker del que se resta lo ya apuntado. |
| `GET` / `PUT` / `DELETE` | `/api/transactions/[id]` | Solo sobre transacciones propias (`404` en caso contrario). `PUT` acepta cualquier subconjunto de `type, quantity, pricePerUnit, fees, date`. `PUT` y `DELETE` devuelven `400` si el cambio dejaría ventas sin cubrir. |

## Assets

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/assets` | Assets que el usuario ha operado (contado, staking o apalancado) o tiene en su watchlist. No devuelve los de otras cuentas. |
| `GET` | `/api/assets/[ticker]` | Datos actuales de un asset (usado por el modal de venta para precargar el precio). |
| `POST` | `/api/assets/refresh-user` | Refresca los precios de los activos del usuario, incluida su watchlist (botón "Actualizar"). Omite los assets inactivos (posiciones ya cerradas), salvo que estén en su watchlist o en una posición apalancada abierta. Cupo: 3 por minuto. Acciones y cripto se piden a Alpaca y el tipo de cambio a Twelve Data; lo que Alpaca no devuelva pasa al respaldo (Twelve Data y CoinGecko), y lo que no quepa en el cupo por minuto de Twelve Data vuelve como `deferred`/`deferredTickers`. |
| `GET` | `/api/system/status` | Estado del suministro de precios: `{ priceFeed: { usingFallback, provider, since, reason, consecutiveFailures, lastSuccessAt } }`. `usingFallback` es `true` cuando Alpaca lleva al menos 3 refrescos seguidos fallando y 10 minutos desde el primero; `since` y `reason` dicen desde cuándo y por qué. Lo consulta la cabecera del panel para mostrar "Usando el sistema de respaldo". |

## Divisas

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/currency-exchanges` | Cambios del usuario enriquecidos con tipo actual y P&L, resumen y tipos vigentes. |
| `POST` | `/api/currency-exchanges` | Body `{ fromCurrency, toCurrency, amount, exchangeRate, date }` (EUR/USD). |
| `GET` / `PUT` / `DELETE` | `/api/currency-exchanges/[id]` | Solo sobre cambios propios. |

## Staking

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/staking` | Resumen, criptos en cartera (`staked`, `available`, `rewardsNoted`) y `stakings`: uno por etapa, con sus movimientos, recompensa y APY real. |
| `POST` | `/api/staking` | Registra un movimiento según `type`. `STAKE` (por defecto): `{ assetTicker, amountStaked, manualApy, lockPeriodDays?, startDate, withdrawnDate? }`, se suma al staking abierto de la moneda. `UNSTAKE`: `{ assetTicker, date, amount, brokerTotal? }` o `all: true`; con `brokerTotal` apunta también la recompensa que falte. `REWARD`: `{ assetTicker, date }` y `amount`, `brokerTotal` (total acumulado del bróker, del que se resta lo ya apuntado) o `none: true`. |
| `PUT` / `DELETE` | `/api/staking/[id]` | Corregir o borrar un movimiento. Una recompensa va unida a su compra a coste 0. |

## Apalancar (CFD / margen)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/leverage` | Resumen (garantía, exposición, P&L latente y realizado, riesgo), posiciones abiertas valoradas a precio actual (`evaluation`: P&L bruto/neto, swap devengado, precio y proximidad de liquidación) e historial de cerradas. |
| `POST` | `/api/leverage` | Body `{ assetTicker, assetType?: STOCK|CRYPTO|INDEX|FOREX, direction: LONG|SHORT, margin, leverage, entryPrice, openFee?, spread?, dailySwap?, stopLoss?, takeProfit?, notes?, openedAt }`. Exposición, cantidad y precio de liquidación se calculan en el servidor. Crea el asset si no existe. |
| `GET` / `PUT` / `DELETE` | `/api/leverage/[id]` | Solo sobre posiciones propias (`404` en caso contrario). `PUT` acepta `openedAt, dailySwap, openFee, notes` (y `stopLoss, takeProfit, spread`, que la UI no usa) y solo en posiciones abiertas. |
| `POST` | `/api/leverage/[id]/close` | Body `{ closePrice?, closeFee?, closedAt?, reason?: MANUAL|TAKE_PROFIT|STOP_LOSS|LIQUIDATION }`. Calcula días, comisiones totales, P&L bruto/neto y ROI. En `LIQUIDATION` la pérdida bruta se fija en el 50 % de la garantía y el precio de cierre es opcional. |

## Watchlist

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/watchlist` | Activos en seguimiento con su precio actual (`currentPrice`) y sus precios de compra y de venta (`buyPrice`, `sellPrice`; `null` si no se han definido), más `purchases`: las compras que siguen en cartera (`{ price, quantity, date }`). |
| `POST` | `/api/watchlist` | Body `{ assetTicker, buyPrice?, sellPrice?, notes?, assetType? }`. Los dos precios son opcionales e independientes; con los dos, el de compra debe ser menor (`400`). Crea el asset si no existe. |
| `PATCH` / `DELETE` | `/api/watchlist/[id]` | Solo sobre items propios. `PATCH` acepta `buyPrice`, `sellPrice` y `notes` por separado; `null` borra el precio. |

## Informes

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/reports` | Lista de informes (sin HTML). |
| `POST` | `/api/reports` | Body `{ title, periodStart: 'YYYY-MM', periodEnd: 'YYYY-MM', html, notes? }` (máx. 4 MB → `413`). |
| `PATCH` / `DELETE` | `/api/reports/[id]` | `PATCH` actualiza `notes`. |
| `GET` | `/api/reports/[id]/view` | Devuelve el HTML con CSP restrictiva. Acepta el token por cabecera o por la cookie `auth_token`. |

## Simulación IA (solo la cuenta de `SIMULATION_OWNER_EMAIL`)

Para cualquier otra cuenta estas rutas responden `404`, como si no existieran; sin sesión, `401`.

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/simulation` | Estado completo: `phase` (ventana `open` o semana `running`, con sus sesiones, `lockAt` y `closeAt`), `rounds` (cada semana con sus respuestas, apuestas, precios de entrada, máximo, mínimo y cierre, y resultados: si la orden de entrada se ejecutó, si la cerró el stop o el objetivo, qué parte venía de la semana anterior y qué parte se mantiene, los dividendos cobrados o pagados; y de cada respuesta, `notes` (lo que el modelo se deja para la semana siguiente), `chosenModel`, `feesPct` (comisiones de la semana, con `rotationPct` por vender lo que no repitió) y `ordersPct` (lo que sus órdenes sumaron o restaron frente a no ponerlas)), `standings` (con `feesPct` y `ordersPct` acumulados), las referencias `benchmark` (S&P 500) y `owner` (la cartera real de la cuenta, en % sobre el mismo capital), `curve` (capital de todos tras cada semana) y, con la ventana abierta, `prompts` (el de cada modelo, con su historial y sus posiciones abiertas). Si una ronda empezada no está liquidada, pide a Alpaca las barras diarias y los dividendos de la semana (como mucho cada 10 minutos) y la liquida cuando la semana ha cerrado; a una ronda liquidada sin dividendos consultados se los pide una vez; si el orden de las órdenes de una apuesta dentro de un día decide su resultado, pide también las barras de un minuto de esa sesión (una vez). `priceWarning` avisa si alguna de esas peticiones falla. |
| `POST` | `/api/simulation/entries` | Body `{ model: chatgpt\|claude\|gemini\|grok, response, chosenModel? }`: el texto del chat con su bloque JSON (`modelo`, `esfuerzo` y `notas` opcionales y `apuestas`, cada una con `entrada`, `objetivo` y `stop` opcionales). Valida el formato (el orden de esos tres precios, al menos una apuesta, sin límite de activos más que un tope técnico de 50; pesos que suman 100, dirección, convicción) y que Alpaca conozca cada activo; `400` con `errors` (todos los fallos a la vez). Crea la ronda de la semana si no existía. `409` si ese modelo ya tiene respuesta o la semana ya está en curso. |
| `DELETE` | `/api/simulation/entries/[id]` | Quita una respuesta mientras su ronda no ha empezado (`409` después). Si era la última, borra la ronda. |

## Cron jobs (`Authorization: Bearer <CRON_SECRET>`)

Los lanza a su hora (UTC) el Worker de Cloudflare de `cloudflare/cron-worker`; en la ejecución de en punto, el snapshot va después del refresco de precios. El backup puede lanzarse además a mano desde GitHub Actions.

| Método | Ruta | Programación | Descripción |
| --- | --- | --- | --- |
| `POST` | `/api/cronjobs/refresh-assets` | cada 5 min | Refresca el precio de todos los assets, activos o no y a cualquier hora: acciones y cripto en Alpaca (con el mercado cerrado guarda el cierre oficial) y EUR/USD en Twelve Data. Lo que Alpaca no devuelva, porque ha fallado o porque no lo cubre, pasa al respaldo (Twelve Data para acciones e índices, CoinGecko para cripto), que solo pide los assets activos, las acciones con el mercado abierto y lo que lleve 20 minutos sin actualizarse; lo que no quepa en el cupo por minuto de Twelve Data queda `deferred` para la siguiente ejecución. La respuesta incluye `primary` (precios obtenidos de Alpaca) y `primaryError` (motivo, si ha fallado). `502` si no se consigue ni un precio. Con un JWT de usuario refresca solo ese usuario. |
| `POST` | `/api/cronjobs/snapshot` | cada hora | Activa/desactiva assets (según las posiciones abiertas de cada usuario) y guarda un snapshot de cartera por usuario. `500` si no se pueden guardar los snapshots. |
| `POST` | `/api/cronjobs/backup-db` | día 1 de cada mes, 03:00 UTC | Dump SQL completo subido a Cloudflare R2. |
