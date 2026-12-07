CREATE TABLE `theme_entitlements` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`theme_id` text NOT NULL,
	`source` text NOT NULL,
	`store` text,
	`store_transaction_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `theme_entitlements_user_theme` ON `theme_entitlements` (`user_id`,`theme_id`);--> statement-breakpoint
ALTER TABLE `adventures` ADD `theme_id` text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE `adventures` ADD `title_slot` text;--> statement-breakpoint
ALTER TABLE `feed_posts` ADD `theme_id` text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE `profiles` ADD `theme_id` text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE `profiles` ADD `title_keys_json` text;--> statement-breakpoint
ALTER TABLE `profiles` ADD `tutorial_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
-- 전리품 칸: 칸 행을 넣고(이름은 노말 — 화면은 테마 글을 쓴다), 가방을 칸 id로 옮기고, 옛 행을 지운다.
-- 옛 id와 칸은 1:1이라 같은 사람의 두 줄이 합쳐질 일이 없다. 칸 정의 원본: packages/shared/src/themes/slots.ts
INSERT OR IGNORE INTO `inventory_items` (`id`, `key`, `name`, `description`, `rarity`, `icon`, `category`, `color_role`, `flavor_text`, `source_condition`, `created_at`) VALUES
  ('rain', 'rain', '젖은 망토', '비 오는 날의 여정에서 얻는 장비', 1, '🧥', 'equipment', 'mind', '회색 하늘 아래에서도 목적지를 향한 자에게 주어지는 망토.', '비 오는 날 밖에 다녀오면', '2026-12-07T00:00:00.000Z'),
  ('meeting', 'meeting', '회의의 룬 조각', '원탁 회의에서 떨어진 파편', 2, '💠', 'memory', 'will', '끝나지 않을 것 같은 원탁 회의에서 떨어진 정신력의 파편.', '회의·미팅을 마치면', '2026-12-07T00:00:00.000Z'),
  ('meal', 'meal', '김밥의 회복 두루마리', '든든한 한 끼의 기록', 2, '📜', 'consumable', 'recovery', '한 줄의 온기로 모험가의 기력을 되살리는 두루마리.', '끼니를 챙기면', '2026-12-07T00:00:00.000Z'),
  ('workout', 'workout', '근력의 불씨', '단련장에서 피어난 불씨', 2, '🔥', 'equipment', 'health', '오늘의 땀 한 방울이 내일의 화톳불이 되는 불씨.', '몸을 움직이면', '2026-12-07T00:00:00.000Z'),
  ('cafe', 'cafe', '커피의 성배', '카페에서 발견한 성유물', 3, '☕', 'consumable', 'gold', '흐릿한 아침의 마나를 깨우는 따뜻한 성배.', '카페·커피와 함께한 시간', '2026-12-07T00:00:00.000Z'),
  ('rest', 'rest', '달빛 담요', '달잠의 숲에서 짜인 담요', 3, '🌙', 'equipment', 'fatigue', '달잠의 숲 밤바람을 닮은, 세상에서 가장 포근한 담요.', '충분히 쉬면', '2026-12-07T00:00:00.000Z'),
  ('friend', 'friend', '우정의 조각', '동료와 보낸 시간의 결정', 3, '💎', 'memory', 'social', '함께 웃던 시간의 온도가 그대로 깃든 조각.', '친구·동료와 시간을 보내면', '2026-12-07T00:00:00.000Z'),
  ('done', 'done', '작은 승리의 깃발', '조용한 성취의 증표', 2, '🚩', 'memory', 'health', '아무도 모르게 이겨낸 하루에 꽂는 깃발.', '해야 할 일을 해내면', '2026-12-07T00:00:00.000Z'),
  ('study', 'study', '지혜의 깃펜', '배움의 시간이 남긴 깃펜', 2, '🪶', 'equipment', 'mind', '한 줄을 읽을 때마다 은은히 빛나는 깃펜.', '공부·독서를 하면', '2026-12-07T00:00:00.000Z'),
  ('tidy', 'tidy', '정돈의 부적', '깨끗해진 공간의 마법', 1, '🧹', 'consumable', 'recovery', '먼지를 걷어낸 자리에 좋은 기운이 깃들게 하는 부적.', '청소·정리를 마치면', '2026-12-07T00:00:00.000Z');
--> statement-breakpoint
UPDATE `user_inventory` SET `item_id` = CASE `item_id`
  WHEN 'wet-cloak' THEN 'rain'
  WHEN 'meeting-rune' THEN 'meeting'
  WHEN 'gimbap-scroll' THEN 'meal'
  WHEN 'strength-ember' THEN 'workout'
  WHEN 'coffee-grail' THEN 'cafe'
  WHEN 'moon-blanket' THEN 'rest'
  WHEN 'friendship-shard' THEN 'friend'
  WHEN 'victory-flag' THEN 'done'
  WHEN 'wisdom-quill' THEN 'study'
  WHEN 'tidy-charm' THEN 'tidy'
  ELSE `item_id` END;
--> statement-breakpoint
DELETE FROM `inventory_items` WHERE `id` IN ('wet-cloak', 'meeting-rune', 'gimbap-scroll', 'strength-ember', 'coffee-grail', 'moon-blanket', 'friendship-shard', 'victory-flag', 'wisdom-quill', 'tidy-charm');
