CREATE TABLE `ai_consents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`scope` text NOT NULL,
	`granted` integer NOT NULL,
	`version` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ai_consents_user_idx` ON `ai_consents` (`user_id`,`scope`,`id`);--> statement-breakpoint
CREATE TABLE `ai_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`adventure_id` text,
	`image_key` text,
	`reason` text NOT NULL,
	`generated_by` text,
	`theme_id` text,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	`handled_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`adventure_id`) REFERENCES `adventures`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `ai_reports_status_idx` ON `ai_reports` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_reports_user_idx` ON `ai_reports` (`user_id`);--> statement-breakpoint
ALTER TABLE `entries` ADD `stay_home` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `plans` ADD `stay_home` integer;