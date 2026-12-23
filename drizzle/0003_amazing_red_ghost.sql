CREATE TABLE `sorting` (
	`work_date` text NOT NULL,
	`label` text NOT NULL,
	`kind` text NOT NULL,
	`job` text,
	PRIMARY KEY(`work_date`, `label`)
);
