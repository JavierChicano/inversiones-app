-- «Simulación IA»: notas que cada modelo se deja para la semana siguiente, el modelo y modo que
-- eligió quien lleva la simulación (el modelo solo dice lo que cree ser) y cuándo se consultaron
-- los dividendos de la semana de cada ronda.
ALTER TABLE `simulation_entries` ADD `notes` text;
--> statement-breakpoint
ALTER TABLE `simulation_entries` ADD `chosen_model` text;
--> statement-breakpoint
ALTER TABLE `simulation_rounds` ADD `dividends_at` integer;
