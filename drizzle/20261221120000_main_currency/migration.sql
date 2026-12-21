-- Moneda principal del panel ('EUR' | 'USD'), elegible en el Perfil. La columna existía con
-- DEFAULT 'USD' pero no se usaba y el panel enseñaba euros a todos: se pone 'EUR' para que nadie
-- note el cambio. El DEFAULT del DDL se queda (cambiarlo en SQLite exige reconstruir la tabla);
-- el registro guarda 'EUR' de forma explícita.
UPDATE `users` SET `currency_preference` = 'EUR' WHERE `currency_preference` IS NULL OR `currency_preference` <> 'EUR';
