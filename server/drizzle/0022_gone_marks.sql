-- restore.sh가 옛 백업에 이 표를 먼저 만들어 둘 수 있다
CREATE TABLE IF NOT EXISTS `gone_marks` (
	`mark` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL
);
