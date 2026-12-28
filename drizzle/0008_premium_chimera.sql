ALTER TABLE `meal` ADD `edited` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Nothing recorded which of these were changed by hand, so none of them can be corrected by their sender.
UPDATE `meal` SET `edited` = 1 WHERE `key` IS NOT NULL;
