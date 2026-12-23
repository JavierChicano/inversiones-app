-- Watchlist con dos precios opcionales: compra y venta. El de venta es la columna `target_price`
-- que ya existía (los objetivos guardados eran precios de venta), así que no se mueve ningún dato.
ALTER TABLE `watchlist` ADD `buy_price` real;
