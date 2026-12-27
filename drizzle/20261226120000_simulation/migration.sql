-- «Simulación IA»: rondas semanales, respuestas de cada modelo y precios semanales de los activos.
CREATE TABLE IF NOT EXISTS `simulation_rounds` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`week_start` text NOT NULL,
	`commission_rate` real NOT NULL,
	`prices_updated_at` integer,
	`settled_at` integer,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `simulation_rounds_user_week_idx` ON `simulation_rounds` (`user_id`, `week_start`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `simulation_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`round_id` integer NOT NULL,
	`model` text NOT NULL,
	`model_version` text,
	`prompt_version` text NOT NULL,
	`prompt` text NOT NULL,
	`response` text NOT NULL,
	`bets` text NOT NULL,
	`imported_at` integer NOT NULL,
	FOREIGN KEY (`round_id`) REFERENCES `simulation_rounds`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `simulation_entries_round_model_idx` ON `simulation_entries` (`round_id`, `model`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `simulation_prices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`round_id` integer NOT NULL,
	`ticker` text NOT NULL,
	`open` real NOT NULL,
	`high` real NOT NULL,
	`low` real NOT NULL,
	`close` real NOT NULL,
	`bars` text NOT NULL,
	FOREIGN KEY (`round_id`) REFERENCES `simulation_rounds`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `simulation_prices_round_ticker_idx` ON `simulation_prices` (`round_id`, `ticker`);
