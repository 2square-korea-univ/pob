ALTER TABLE `auth_identities` ADD `verified_at` text;--> statement-breakpoint
ALTER TABLE `users` ADD `login_lost_provider` text;