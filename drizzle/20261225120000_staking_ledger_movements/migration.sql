-- Staking como libro de movimientos: cada fila es algo que ha pasado (alta, retirada o recompensa)
-- con su propia fecha. El saldo, las etapas y el APY real se calculan de ahí; `staking_positions`
-- se conserva sin usar.
ALTER TABLE `staking_events` ADD `event_date` integer;--> statement-breakpoint
ALTER TABLE `staking_events` ADD `apy` real;--> statement-breakpoint
ALTER TABLE `staking_events` ADD `lock_days` integer DEFAULT 0;--> statement-breakpoint
ALTER TABLE `staking_events` ADD `withdraw_all` integer DEFAULT false;--> statement-breakpoint
ALTER TABLE `staking_events` ADD `transaction_id` integer;--> statement-breakpoint
CREATE INDEX `staking_events_transaction_idx` ON `staking_events` (`transaction_id`);--> statement-breakpoint
UPDATE `staking_events` SET `event_date` = `created_at`;--> statement-breakpoint
UPDATE `staking_events` SET `apy` = `realized_apy` WHERE `event_type` = 'STAKE';--> statement-breakpoint
UPDATE `staking_events` SET `event_type` = 'UNSTAKE', `withdraw_all` = 1 WHERE `event_type` = 'CLOSE';
