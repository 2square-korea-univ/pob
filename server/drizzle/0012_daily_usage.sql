CREATE TABLE `daily_usage` (
	`day` text NOT NULL,
	`subject` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`day`, `subject`, `kind`)
);
--> statement-breakpoint
CREATE INDEX `daily_usage_subject_idx` ON `daily_usage` (`subject`);