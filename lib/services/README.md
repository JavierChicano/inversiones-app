# Precios de los assets

Cómo se obtienen y se refrescan los precios de acciones, criptomonedas y el tipo de cambio.

## Quién da cada precio

| Activo | Proveedor principal | Respaldo |
| --- | --- | --- |
| Acciones y ETF de EE. UU. | **Alpaca** (`alpaca.service.js`) | Twelve Data |
| Criptomonedas | **Alpaca** (pares contra USD) | CoinGecko |
| Tipo de cambio EUR/USD | **Twelve Data** | — |
| Índices | Twelve Data (plan Pro; el gratuito los rechaza) | — |

El refresco lo orquesta `assetRefresh.service.js`. El cron lo lanza cada 5 minutos.

### Alpaca (principal)

- **API:** https://data.alpaca.markets — requiere `ALPACA_API_KEY` y `ALPACA_API_SECRET` (sirve la cuenta gratuita "paper", que se abre solo con un correo).
- **Límite:** 200 peticiones por minuto. Una petición cuenta como una sola lleve los símbolos que lleve (probado con 4.000), así que el número de activos no gasta cupo. Cada refresco hace 3 peticiones: dos de acciones y una de cripto.
- **No cubre:** forex, índices ni bolsa europea. Un símbolo que no tiene no rompe la petición: no viene en la respuesta y pasa al respaldo.
- **Formato de los símbolos:** Alpaca rechaza la petición entera (400) si un símbolo está mal formado: en acciones solo admite letras y puntos (`BRK.B` sí; `BRK-B`, `3M` o `A1` no) y en cripto solo letras (`1INCH` o `USD1` no). Esos tickers se filtran antes de preguntar y van directos al respaldo.

**Precio de una acción** (`pickStockPrice`). El plan gratuito da dos fuentes y se combinan:

1. `iex`: tiempo real, pero de una sola bolsa (entre el 2 % y el 6 % del volumen). Si su última operación es de la sesión normal y tiene menos de 15 minutos, se usa esa.
2. `delayed_sip`: todas las bolsas, con 15 minutos de retraso. Si IEX no tiene una operación reciente, se usa el cierre de su barra diaria: con el mercado abierto es el precio de hace un cuarto de hora; con el mercado cerrado, el cierre oficial de la última sesión.

Medido en una sesión completa contra el precio consolidado real: en valores líquidos IEX se desvía un 0,01 % de mediana y el consolidado con retraso un 0,3 %; en valores que apenas negocian en IEX es al revés. Coger la operación más reciente de las dos acierta en ambos casos.

Las operaciones de fuera de horario (condiciones `T` y `U`) se descartan: tras el cierre el precio queda fijo en el cierre oficial hasta la siguiente apertura. La regla no mira el reloj ni el calendario, así que vale igual en festivos y en sesiones que cierran antes.

**Precio de una cripto** (`pickCryptoPrice`). Punto medio de la horquilla de compra/venta, si tiene menos de 10 minutos y menos de un 2 % de ancho. En Alpaca las operaciones de cripto son escasas (la última puede tener horas) pero la horquilla se mueve cada pocos segundos; su punto medio difiere un 0,04 % de mediana del precio de CoinGecko. Los pares que Alpaca dejó de negociar devuelven datos de hace años: se descartan y la moneda pasa a CoinGecko.

### Twelve Data (tipo de cambio y respaldo de acciones)

- **API:** https://api.twelvedata.com — requiere `TWELVE_DATA_API_KEY`.
- **Límite del plan gratuito:** 8 créditos por minuto y 800 al día; cada símbolo consultado cuesta 1 crédito, vaya solo o en lote, y una petición rechazada también lo gasta.
- **Uso normal:** solo EUR/USD, una vez por refresco: 288 créditos al día.

**Reparto del cupo por minuto.** El contador vive en la tabla `rate_limits` (clave `twelvedata:credits`) y lo comparten el cron, el botón "Actualizar" y las altas de assets. En cada refresco va primero el tipo de cambio y después las acciones de respaldo, ordenadas por antigüedad (primero las que no tienen precio, luego las que llevan más tiempo sin actualizarse). Las que no caben vuelven como `deferred` y, al ser ahora las más antiguas, entran las primeras en la siguiente ejecución. Con un plan de pago, sube `TWELVE_DATA_CREDITS_PER_MINUTE`.

### CoinGecko (respaldo de cripto)

- **API:** https://api.coingecko.com/api/v3, sin clave. Todas las monedas en una llamada (`/simple/price`).
- La API pública limita por IP (unas 5 llamadas por minuto, compartidas con otros servicios alojados en la misma plataforma) y no está pensada para sondeos frecuentes: por eso es respaldo y no fuente principal.
- También da el nombre al dar de alta una criptomoneda (`/coins/{id}`).

## Cuándo actúa el respaldo

Para lo que Alpaca no haya devuelto, sea porque ha fallado la petición o porque no cubre ese activo (por ejemplo BNB).

- **Botón "Actualizar":** se pide todo lo que falte.
- **Cron:** se dosifica para no agotar los cupos. Solo se piden los assets activos, las acciones solo con el mercado abierto y cada activo como mucho una vez cada 20 minutos.

## Aviso "Usando el sistema de respaldo"

Cada refresco anota en la tabla `provider_status` si Alpaca ha respondido (`priceFeedStatus.service.js`). Cuando lleva al menos 3 refrescos seguidos fallando y 10 minutos desde el primero, `GET /api/system/status` devuelve `usingFallback: true` con el motivo y la hora, y la cabecera del panel lo muestra en rojo. Un fallo suelto no avisa; en cuanto Alpaca vuelve a responder, el aviso desaparece.

Que Alpaca no cubra un activo no cuenta como fallo. Que falten las claves, sí: el aviso dice "sin configurar".

## Qué se refresca

- **Cron (cada 5 minutos):** todos los assets de la tabla, activos o no, a cualquier hora.
- **Botón "Actualizar":** los que sigue el usuario (operados, apalancados abiertos y en watchlist), sin los inactivos.

## Alta de un asset

Al crear un asset con solo `ticker` y `type` (`createAsset`), se consulta su nombre y un primer precio: Twelve Data para acciones (1 crédito) y CoinGecko para cripto. El cron lo actualiza con el precio de Alpaca en la siguiente ejecución.

## Manejo de errores

- **Al crear un asset** (`fetchAssetData`): si la API falla o el ticker no se encuentra se usan valores por defecto (`name` = ticker, `currentPrice` = 0) y la aplicación continúa.
- **Al refrescar precios:** un fallo o un precio no válido (0, vacío) se reporta como error y **se conserva el precio anterior** en la base de datos. Nunca se escribe un 0 por un fallo del proveedor.
- Todas las llamadas tienen un timeout de 10 segundos para que un proveedor colgado no bloquee el cron.
