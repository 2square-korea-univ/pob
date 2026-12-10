ALTER TABLE `adventures` ADD `plan_json` text;--> statement-breakpoint
ALTER TABLE `plans` ADD `source_entry_id` text;--> statement-breakpoint
ALTER TABLE `plans` ADD `bonus_xp` integer DEFAULT 0 NOT NULL;