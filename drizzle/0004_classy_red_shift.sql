CREATE TABLE `calendar` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account` text NOT NULL,
	`source_id` text NOT NULL,
	`name` text NOT NULL,
	`chosen` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`account`) REFERENCES `calendar_account`(`email`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_source` ON `calendar` (`account`,`source_id`);--> statement-breakpoint
CREATE TABLE `calendar_account` (
	`email` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`synced_at` integer,
	`problem` text
);
--> statement-breakpoint
CREATE TABLE `calendar_event` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`calendar_id` integer NOT NULL,
	`uid` text NOT NULL,
	`work_date` text NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`title` text NOT NULL,
	`private` integer NOT NULL,
	FOREIGN KEY (`calendar_id`) REFERENCES `calendar`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `calendar_event_day` ON `calendar_event` (`work_date`);--> statement-breakpoint
CREATE INDEX `calendar_event_start` ON `calendar_event` (`calendar_id`,`start_at`);