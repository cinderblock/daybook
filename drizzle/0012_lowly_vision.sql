ALTER TABLE `line` ADD `sent_hours` real;--> statement-breakpoint
ALTER TABLE `line` ADD `sent_note` text;--> statement-breakpoint
-- What was sent before now could no longer be changed here, so it's what the line still says.
UPDATE `line` SET
  `sent_hours` = `hours` + coalesce((SELECT sum(a.`hours`) FROM `answer` a WHERE a.`work_date` = `line`.`work_date` AND a.`job` = `line`.`job`), 0),
  `sent_note` = trim(`note` || coalesce((
    SELECT group_concat('; ' || a.`note`, '' ORDER BY a.`start_at`) FROM `answer` a
    WHERE a.`work_date` = `line`.`work_date` AND a.`job` = `line`.`job` AND a.`note` <> ''
  ), ''), '; ')
WHERE `sent_at` IS NOT NULL;
