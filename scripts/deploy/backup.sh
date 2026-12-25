#!/bin/bash
# 하루던전 매일 백업 (docs/OPERATIONS.md) — systemd 타이머 pob-backup.timer가 매일 새벽에 부른다.
#   운영 DB 스냅샷(온라인 백업 → 무결성 검사 → 지운 글자 비우기 → gzip) → backups/daily/
#   광장 사진 스냅샷(바뀌지 않은 파일은 전날 것과 하드링크) → backups/photos/<때>/
#   KEEP_DAILY일을 넘기기 전에 지운다(lib.sh drop_old_backups) — 지운 기록·사진도 그 안에 백업에서 사라진다(개인정보 처리방침과 같게 둘 것)

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local b="$POB_HOME/backups" db photos="" pair last staged at
  drop_old_backups || return 1
  exec 8>"$STATE/backup.lock"
  flock -w 60 8 || return 1
  stage=$(mktemp -d "$b/tmp/daily.XXXXXXXX") || return 1
  trap 'rm -rf -- "$stage"' EXIT
  staged=$(snapshot_db "tmp/${stage##*/}") || { log "DB 백업 실패"; notify "매일 백업 실패"; return 1; }
  db="$b/daily/${staged##*/}"
  at="${db##*/haru-}"; at="${at%.sqlite.gz}"
  [[ ! -e "$db" && ! -e "$b/photos/$at" ]] || { log "같은 시각의 백업이 이미 있어요"; return 1; }

  if [ -d "$PHOTO_DIR" ]; then
    photos="$b/photos/$at"
    pair=$(photo_snapshot latest) || return 1
    if [[ -n "$pair" ]]; then last="$b/photos/${pair#* }"; fi
    rsync -a --delete ${last:+--link-dest="$last"} "$PHOTO_DIR/" "$stage/photos/" || { log "사진 백업 실패"; notify "사진 백업 실패"; return 1; }
    printf '%s\n' "$at" > "$stage/pair" || return 1
  fi
  photo_snapshot verify "$staged" "$stage/photos" || { log "DB와 사진 사본 불일치"; notify "사진 백업 검증 실패"; return 1; }

  printf '{"at":"%s","db":"%s","photos":%s}\n' "$(now)" "$db" "$([ -n "$photos" ] && printf '"%s"' "$photos" || echo null)" \
    > "$stage/status" || return 1
  mv -T "$staged" "$db" || return 1
  log "DB → $db"
  if [[ -n "$photos" ]]; then
    mv -T "$stage/photos" "$photos" && mv -T "$stage/pair" "$b/last-photo-pair" || return 1
    log "사진 → $photos ($(find "$photos" -type f | wc -l)장)"
  fi
  mv -T "$stage/status" "$STATE/last-backup.json" || return 1

  prune "$POB_HOME/backups/pre-restore" "$KEEP_PRE_DEPLOY" 'haru-*.sqlite.gz'
  write_status
}

main "$@"
exit $?
