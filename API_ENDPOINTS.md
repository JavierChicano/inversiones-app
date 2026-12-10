# API Endpoints

Todas las rutas (salvo auth, cron y `/api/markets/holidays`) exigen `Authorization: Bearer <JWT>`. Un token ausente o inválido devuelve `401`; también uno revocado al cerrar sesión, uno anterior al último cambio de contraseña o el de un usuario que ya no existe. Las entradas se validan en `lib/validation/*` y los errores de validación devuelven `400` con `{ error }`. Cuando se agota un cupo de intentos la respuesta es `429` con cabecera `Retry-After`.

## Autenticación

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Registro. Body `{ email, password, name? }`. Devuelve token y fija la cookie `auth_token`. `409` si el email existe. `403` si `REGISTRATION_DISABLED=true`. Cupo: 5 altas por hora e IP. |
| `POST` | `/api/auth/login` | Login. Body `{ email, password }`. Migra hashes antiguos a scrypt de forma transparente. Cupo de contraseñas fallidas: 10 por email y 30 por IP cada 15 min. |
| `POST` | `/api/auth/logout` | Borra la cookie de sesión y revoca el token enviado (cabecera `Authorization` y/o cookie): deja de ser válido aunque exista una copia. |
| `GET` / `POST` | `/api/auth/verify` | Verifica el token (cabecera o body `{ token }`) y devuelve el usuario (`id, email, name, currencyPreference, navbarMarkets`, igual que registro y login). El `GET`, si el token es válido y la cookie de sesión falta o es distinta, la vuelve a fijar con ese token. |
| `POST` | `/api/auth/change-password` | Body `{ currentPassword, newPassword, confirmPassword }`. Invalida todos los tokens anteriores y devuelve `{ token }` nuevo (también renueva la cookie). Cupo: 5 contraseñas actuales incorrectas cada 15 min. |

## Dashboard y análisis

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/dashboard/stats` | Estadísticas, distribución por activo (con lotes abiertos; `hasPrice: false` si el activo aún no tiene precio, en cuyo caso se valora a coste), progresión de snapshots (cada punto con `realizedGain`, el P&L realizado acumulado hasta su fecha) y transacciones del rango. Incluye `leverage` con el resumen de la operativa apalancada en USD y EUR. Query: `startDate`, `endDate`, `sampleEvery`, `maxSnapshots`, `onlyProgression=1`. |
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
| `GET` | `/api/transactions` | Todas las transacciones del usuario (más recientes primero). Query opcional: `ticker`, `type`, `startDate`, `endDate`, `limit`, `offset`. Sin `limit` devuelve todas. Incluye `total`. |
| `POST` | `/api/transactions` | Body `{ ticker, type: BUY\|SELL, assetType?: STOCK\|CRYPTO, quantity, pricePerUnit, fees?, date }`. Crea el asset si no existe (y lo reactiva si estaba inactivo). Una venta mayor que lo que hay en cartera en su fecha devuelve `400`. |
| `GET` / `PUT` / `DELETE` | `/api/transactions/[id]` | Solo sobre transacciones propias (`404` en caso contrario). `PUT` acepta cualquier subconjunto de `type, quantity, pricePerUnit, fees, date`. `PUT` y `DELETE` devuelven `400` si el cambio dejaría ventas sin cubrir. |

## Assets

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/assets` | Catálogo de assets conocidos. |
| `GET` | `/api/assets/[ticker]` | Datos actuales de un asset (usado por el modal de venta para precargar el precio). |
| `POST` | `/api/assets/refresh-user` | Refresca los precios de los activos del usuario, incluida su watchlist (botón "Actualizar"). Cupo: 3 por minuto. Los activos de Twelve Data que no caben en el cupo del minuto vuelven como `deferred`/`deferredTickers`. |

## Divisas

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/currency-exchanges` | Cambios del usuario enriquecidos con tipo actual y P&L, resumen y tipos vigentes. |
| `POST` | `/api/currency-exchanges` | Body `{ fromCurrency, toCurrency, amount, exchangeRate, date }` (EUR/USD). |
| `GET` / `PUT` / `DELETE` | `/api/currency-exchanges/[id]` | Solo sobre cambios propios. |

## Staking

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/staking` | Resumen, posiciones activas (con proyección y movimientos), historial y criptos disponibles. |
| `POST` | `/api/staking` | Body `{ assetTicker, amountStaked, manualApy, lockPeriodDays?, startDate }`. Si ya hay posición activa del ticker, se fusiona (`action: updated`). |
| `POST` | `/api/staking/[id]` | Retirada. Body `{ amountToUnstake }`. Un cierre total reclama la recompensa como compra a coste 0. Todo en una transacción de BD. |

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
| `GET` | `/api/watchlist` | Activos en seguimiento con precio actual y estado del objetivo. |
| `POST` | `/api/watchlist` | Body `{ assetTicker, targetPrice?, notes?, assetType? }`. Crea el asset si no existe. |
| `PATCH` / `DELETE` | `/api/watchlist/[id]` | Solo sobre items propios. |

## Informes

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/reports` | Lista de informes (sin HTML). |
| `POST` | `/api/reports` | Body `{ title, periodStart: 'YYYY-MM', periodEnd: 'YYYY-MM', html, notes? }` (máx. 4 MB → `413`). |
| `PATCH` / `DELETE` | `/api/reports/[id]` | `PATCH` actualiza `notes`. |
| `GET` | `/api/reports/[id]/view` | Devuelve el HTML con CSP restrictiva. Acepta el token por cabecera o por la cookie `auth_token`. |

## Cron jobs (`Authorization: Bearer <CRON_SECRET>`)

Los lanza a su hora (UTC) el Worker de Cloudflare de `cloudflare/cron-worker`; en la ejecución de en punto, el snapshot va después del refresco de precios. El backup puede lanzarse además a mano desde GitHub Actions.

| Método | Ruta | Programación | Descripción |
| --- | --- | --- | --- |
| `POST` | `/api/cronjobs/refresh-assets` | cada 20 min | Refresca precios de todos los usuarios (acciones solo con mercado abierto, assets inactivos omitidos; incluye posiciones al contado, apalancadas y watchlists). Los activos de Twelve Data se piden por antigüedad hasta agotar el cupo por minuto; el resto queda `deferred` para la siguiente ejecución. `502` si no se consigue ni un precio. Con un JWT de usuario refresca solo ese usuario. |
| `POST` | `/api/cronjobs/snapshot` | cada hora | Activa/desactiva assets (según las posiciones abiertas de cada usuario) y guarda un snapshot de cartera por usuario. `500` si no se pueden guardar los snapshots. |
| `POST` | `/api/cronjobs/backup-db` | día 1 de cada mes, 03:00 UTC | Dump SQL completo subido a Cloudflare R2. |
