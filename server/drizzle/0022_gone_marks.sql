-- restore.sh가 옛 백업에 이 표를 먼저 만들어 둘 수 있다
CREATE TABLE IF NOT EXISTS `gone_marks` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mark` text,
	`kind` text NOT NULL,
	`gone_at` text
);
