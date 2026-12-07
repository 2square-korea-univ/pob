CREATE TABLE `quests` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`slot` text NOT NULL,
	`kind` text NOT NULL,
	`theme_id` text DEFAULT 'normal' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`target` integer DEFAULT 1 NOT NULL,
	`progress_json` text DEFAULT '[]' NOT NULL,
	`basis` text,
	`bonus_xp` integer DEFAULT 0 NOT NULL,
	`bonus_stardust` integer DEFAULT 0 NOT NULL,
	`issued_on` text NOT NULL,
	`ends_on` text NOT NULL,
	`completed_at` text,
	`closed_on` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `quests_user_status_idx` ON `quests` (`user_id`,`status`);--> statement-breakpoint
ALTER TABLE `adventures` ADD `quests_json` text DEFAULT '[]' NOT NULL;