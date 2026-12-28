CREATE TABLE `workout` (
	`id` text PRIMARY KEY NOT NULL,
	`work_date` text NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`what` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `workout_day` ON `workout` (`work_date`);