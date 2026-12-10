CREATE TABLE `avatars` (
	`user_id` text PRIMARY KEY NOT NULL,
	`image_key` text,
	`source` text,
	`theme_id` text DEFAULT 'normal' NOT NULL,
	`picks_json` text,
	`image_created_at` text,
	`job_state` text,
	`job_reason` text,
	`job_at` text,
	`selfie_count` integer DEFAULT 0 NOT NULL,
	`cost_micro_usd` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
