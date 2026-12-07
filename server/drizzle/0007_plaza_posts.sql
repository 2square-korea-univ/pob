CREATE TABLE `plaza_ads` (
	`id` text PRIMARY KEY NOT NULL,
	`advertiser` text NOT NULL,
	`brand_mark` text NOT NULL,
	`title` text NOT NULL,
	`meta` text NOT NULL,
	`hobby_id` text,
	`cta` text NOT NULL,
	`url` text,
	`active` integer DEFAULT true NOT NULL,
	`starts_on` text,
	`ends_on` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `plaza_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`blocker_id` text NOT NULL,
	`blocked_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`blocker_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`blocked_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plaza_blocks_unique_idx` ON `plaza_blocks` (`blocker_id`,`blocked_id`);--> statement-breakpoint
CREATE INDEX `plaza_blocks_blocked_idx` ON `plaza_blocks` (`blocked_id`);--> statement-breakpoint
CREATE TABLE `plaza_members` (
	`user_id` text PRIMARY KEY NOT NULL,
	`region` text,
	`hobbies_json` text DEFAULT '[]' NOT NULL,
	`suspended_until` text,
	`suspended_reason` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `plaza_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`post_id` text,
	`position` integer DEFAULT 0 NOT NULL,
	`mime` text NOT NULL,
	`bytes` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`post_id`) REFERENCES `plaza_posts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `plaza_photos_post_idx` ON `plaza_photos` (`post_id`);--> statement-breakpoint
CREATE INDEX `plaza_photos_user_idx` ON `plaza_photos` (`user_id`);--> statement-breakpoint
CREATE TABLE `plaza_posts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`hobby_id` text NOT NULL,
	`region` text,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`detail_json` text NOT NULL,
	`contact` text NOT NULL,
	`starts_at` text,
	`adult_confirmed_at` text,
	`moderation` text DEFAULT 'visible' NOT NULL,
	`hidden_reason` text,
	`hidden_at` text,
	`closed_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `plaza_posts_moderation_idx` ON `plaza_posts` (`moderation`,`created_at`);--> statement-breakpoint
CREATE INDEX `plaza_posts_user_idx` ON `plaza_posts` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `plaza_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`post_id` text NOT NULL,
	`reporter_id` text NOT NULL,
	`reason` text NOT NULL,
	`resolved_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `plaza_posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `plaza_reports_unique_idx` ON `plaza_reports` (`post_id`,`reporter_id`);
--> statement-breakpoint
-- 광고 칸: 광장 목업에 있던 광고를 서버로 옮긴다 (운영자가 넣는 카드, 누르거나 사도 보상은 그대로)
INSERT OR IGNORE INTO `plaza_ads` (`id`, `advertiser`, `brand_mark`, `title`, `meta`, `hobby_id`, `cta`, `url`, `active`, `starts_on`, `ends_on`, `created_at`) VALUES
  ('ad-winter-gloves', '바람결 스포츠', '바람결', '겨울 러닝 장갑 기획전', '첫 구매 15% 할인, 12월 15일까지', 'running', '보러 가기', NULL, 1, '2026-12-01', '2026-12-15', '2026-12-08T00:00:00.000Z');
