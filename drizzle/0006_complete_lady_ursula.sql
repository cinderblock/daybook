CREATE TABLE `capture` (
	`id` text PRIMARY KEY NOT NULL,
	`work_date` text NOT NULL,
	`at` integer NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`url` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `capture_day` ON `capture` (`work_date`);--> statement-breakpoint
CREATE INDEX `capture_at` ON `capture` (`at`);