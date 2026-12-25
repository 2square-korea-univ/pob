CREATE TABLE `nickname_holds` (
	`nickname_key` text PRIMARY KEY NOT NULL,
	`name` text,
	`user_id` text,
	`until` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `nickname_holds_user` ON `nickname_holds` (`user_id`);--> statement-breakpoint
CREATE INDEX `nickname_holds_until` ON `nickname_holds` (`until`);--> statement-breakpoint
ALTER TABLE `users` ADD `nickname` text;--> statement-breakpoint
ALTER TABLE `users` ADD `nickname_key` text;--> statement-breakpoint
ALTER TABLE `users` ADD `nickname_changed_at` text;--> statement-breakpoint
ALTER TABLE `users` ADD `nickname_pick` text;--> statement-breakpoint
ALTER TABLE `users` ADD `nickname_repick` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `users_nickname_key` ON `users` (`nickname_key`);