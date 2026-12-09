#!/bin/bash
# 하루던전 매일 백업 (docs/OPERATIONS.md) — launchd가 매일 새벽에 부른다.
#   운영 DB 스냅샷(온라인 백업 → 무결성 검사 → gzip) → backups/daily/
#   광장 사진 스냅샷(바뀌지 않은 파일은 어제 것과 하드링크) → backups/photos/<때>/
#   오래된 것 정리(KEEP_DAILY일), 큰 로그 줄이기
# 지운 기록·사진은 백업에서 KEEP_DAILY일 뒤에 사라진다 — 개인정보 처리방침의 보관 기간과 같게 둘 것.

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local db photos="" last
  db=$(snapshot_db daily) || { log "DB 백업 실패"; notify "매일 백업 실패"; return 1; }
  log "DB → $db"

  if [ -d "$PHOTO_DIR" ]; then
    photos="$HARU_HOME/backups/photos/$(stamp)"
    last=$(find "$HARU_HOME/backups/photos" -mindepth 1 -maxdepth 1 -type d | sort | tail -n 1)
    rsync -a --delete ${last:+--link-dest="$last"} "$PHOTO_DIR/" "$photos/" || { log "사진 백업 실패"; notify "사진 백업 실패"; return 1; }
    log "사진 → $photos ($(find "$photos" -type f | wc -l | tr -d ' ')장)"
  fi

  prune "$HARU_HOME/backups/daily" "$KEEP_DAILY" 'haru-*.sqlite.gz'
  prune "$HARU_HOME/backups/photos" "$KEEP_DAILY" '*'
  prune "$HARU_HOME/backups/pre-restore" "$KEEP_PRE_DEPLOY" 'haru-*.sqlite.gz'

  # 로그는 10MB를 넘으면 뒤쪽 2MB만 남긴다 (launchd는 로그를 돌리지 않는다)
  local f
  for f in "$HARU_HOME"/logs/*.log; do
    [ -f "$f" ] && [ "$(stat -f %z "$f")" -gt 10485760 ] && { tail -c 2097152 "$f" > "$f.tmp" && cat "$f.tmp" > "$f" && rm -f "$f.tmp"; }
  done

  jq -n --arg at "$(now)" --arg db "$db" --arg photos "$photos" '{at: $at, db: $db, photos: (if $photos == "" then null else $photos end)}' \
    > "$STATE/last-backup.json"
  write_status
}

main "$@"
exit $?
