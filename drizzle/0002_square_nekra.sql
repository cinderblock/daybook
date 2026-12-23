CREATE TABLE `meal` (
	`id` text PRIMARY KEY NOT NULL,
	`work_date` text NOT NULL,
	`at` integer NOT NULL,
	`name` text NOT NULL,
	`items` text NOT NULL,
	`calories` integer,
	`key` text,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meal_key_unique` ON `meal` (`key`);--> statement-breakpoint
CREATE INDEX `meal_day` ON `meal` (`work_date`);