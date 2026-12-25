CREATE TABLE `plaza_ad_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`reporter_id` text NOT NULL,
	`reason` text NOT NULL,
	`resolved_at` text,
	`resolution` text,
	`created_at` text NOT NULL,
	`ad_id` text NOT NULL,
	FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ad_id`) REFERENCES `plaza_ads`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plaza_ad_reports_open_idx` ON `plaza_ad_reports` (`ad_id`,`reporter_id`) WHERE "plaza_ad_reports"."resolved_at" is null;--> statement-breakpoint
CREATE INDEX `plaza_ad_reports_reporter_idx` ON `plaza_ad_reports` (`reporter_id`);--> statement-breakpoint
CREATE TABLE `plaza_moderation_log` (
	`id` text PRIMARY KEY NOT NULL,
	`target` text NOT NULL,
	`target_id` text NOT NULL,
	`action` text NOT NULL,
	`reports` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `plaza_moderation_log_time_idx` ON `plaza_moderation_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `plaza_moderation_log_target_idx` ON `plaza_moderation_log` (`target_id`);--> statement-breakpoint
CREATE TABLE `plaza_person_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`reporter_id` text NOT NULL,
	`reason` text NOT NULL,
	`resolved_at` text,
	`resolution` text,
	`created_at` text NOT NULL,
	`user_id` text NOT NULL,
	`post_id` text NOT NULL,
	FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`post_id`) REFERENCES `plaza_posts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plaza_person_reports_open_idx` ON `plaza_person_reports` (`user_id`,`reporter_id`,`post_id`) WHERE "plaza_person_reports"."resolved_at" is null;--> statement-breakpoint
CREATE INDEX `plaza_person_reports_reporter_idx` ON `plaza_person_reports` (`reporter_id`);--> statement-breakpoint
DROP INDEX `plaza_reports_unique_idx`;--> statement-breakpoint
ALTER TABLE `plaza_reports` ADD `resolution` text;--> statement-breakpoint
CREATE UNIQUE INDEX `plaza_reports_open_idx` ON `plaza_reports` (`post_id`,`reporter_id`) WHERE "plaza_reports"."resolved_at" is null;--> statement-breakpoint
CREATE INDEX `plaza_reports_reporter_idx` ON `plaza_reports` (`reporter_id`);--> statement-breakpoint
ALTER TABLE `plaza_photos` ADD `review` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `plaza_photos` ADD `reviewed_at` text;--> statement-breakpoint
CREATE INDEX `plaza_photos_review_idx` ON `plaza_photos` (`review`,`created_at`);--> statement-breakpoint
ALTER TABLE `plaza_posts` ADD `edited_at` text;