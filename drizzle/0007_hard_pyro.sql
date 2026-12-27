CREATE TABLE `jot` (
	`id` text PRIMARY KEY NOT NULL,
	`work_date` text NOT NULL,
	`at` integer NOT NULL,
	`text` text NOT NULL,
	`sorted_at` integer
);
--> statement-breakpoint
CREATE INDEX `jot_day` ON `jot` (`work_date`);