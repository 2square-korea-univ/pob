CREATE TABLE `plaza_rejected_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`post_id` text NOT NULL,
	`mime` text NOT NULL,
	`rejected_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`post_id`) REFERENCES `plaza_posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `plaza_rejected_photos_post_idx` ON `plaza_rejected_photos` (`post_id`);--> statement-breakpoint
CREATE INDEX `plaza_rejected_photos_user_idx` ON `plaza_rejected_photos` (`user_id`);--> statement-breakpoint
ALTER TABLE `plaza_photos` ADD `review_gate` integer DEFAULT false NOT NULL;--> statement-breakpoint
INSERT INTO `plaza_rejected_photos` (`id`, `user_id`, `post_id`, `mime`, `rejected_at`) SELECT `id`, `user_id`, `post_id`, `mime`, coalesce(`reviewed_at`, `created_at`) FROM `plaza_photos` WHERE `review` = 'rejected' AND `post_id` IS NOT NULL;--> statement-breakpoint
DELETE FROM `plaza_photos` WHERE `review` = 'rejected';
