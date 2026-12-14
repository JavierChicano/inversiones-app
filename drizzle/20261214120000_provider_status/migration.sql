CREATE TABLE IF NOT EXISTS `provider_status` (
	`provider` text PRIMARY KEY NOT NULL,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`failing_since` integer,
	`last_error` text,
	`last_failure_at` integer,
	`last_success_at` integer
);
