#!/bin/bash
# 하루던전 매일 백업 (docs/OPERATIONS.md) — systemd 타이머 pob-backup.timer가 매일 새벽에 부른다.
#   운영 DB 스냅샷(온라인 백업 → 무결성 검사 → gzip) → backups/daily/
#   광장 사진 스냅샷(바뀌지 않은 파일은 전날 것과 하드링크) → backups/photos/<때>/
#   KEEP_DAILY일보다 오래된 것은 지운다 — 지운 기록·사진도 그만큼 뒤에 백업에서 사라진다(개인정보 처리방침과 같게 둘 것)

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local db photos="" last
  db=$(snapshot_db daily) || { log "DB 백업 실패"; notify "매일 백업 실패"; return 1; }
  log "DB → $db"

  if [ -d "$PHOTO_DIR" ]; then
    photos="$POB_HOME/backups/photos/$(stamp)"
    last=$(find "$POB_HOME/backups/photos" -mindepth 1 -maxdepth 1 -type d | sort | tail -n 1)
    rsync -a --delete ${last:+--link-dest="$last"} "$PHOTO_DIR/" "$photos/" || { log "사진 백업 실패"; notify "사진 백업 실패"; return 1; }
    log "사진 → $photos ($(find "$photos" -type f | wc -l)장)"
  fi

  prune "$POB_HOME/backups/daily" "$KEEP_DAILY" 'haru-*.sqlite.gz'
  prune "$POB_HOME/backups/photos" "$KEEP_DAILY" '*'
  prune "$POB_HOME/backups/pre-restore" "$KEEP_PRE_DEPLOY" 'haru-*.sqlite.gz'
  # 배포·복원 직전 백업(깨져서 옮겨 둔 broken-*도)은 KEEP_DAILY일을 넘기지 않는다 — 지운 데이터가 백업에 남는 기간을 처리방침과 같게
  find "$POB_HOME/backups/pre-deploy" "$POB_HOME/backups/pre-restore" -type f \( -name 'haru-*.sqlite.gz' -o -name 'broken-*.sqlite*' \) \
    -mtime +"$KEEP_DAILY" -delete

  printf '{"at":"%s","db":"%s","photos":%s}\n' "$(now)" "$db" "$([ -n "$photos" ] && printf '"%s"' "$photos" || echo null)" \
    > "$STATE/last-backup.json"
  write_status
}

main "$@"
exit $?
