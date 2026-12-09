#!/bin/bash
# 하루던전 백업 복원 (docs/OPERATIONS.md 복원) — 서버를 멈추고, 지금 DB를 pre-restore로 한 번 더 떠 두고, 바꾸고, 다시 켠다.
#
#   restore.sh <backups/…/haru-….sqlite.gz> [사진 스냅샷 폴더 backups/photos/<때>]
#
# 사진 폴더를 주면 광장 사진도 그 날로 맞춘다(DB와 같은 날 것을 고를 것 — 사진 행은 DB에 있다).

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local src="$1" photos="$2" tmp safety
  [ -f "$src" ] || { echo "사용: restore.sh <백업 .sqlite.gz> [사진 스냅샷 폴더]" >&2; return 2; }
  [ -z "$photos" ] || [ -d "$photos" ] || { echo "사진 스냅샷 폴더가 없어요: $photos" >&2; return 2; }

  tmp="$DATA_DIR/restore-$(stamp).sqlite"
  case "$src" in
    *.gz) gunzip -c "$src" > "$tmp" ;;
    *) cp "$src" "$tmp" ;;
  esac || return 1
  if [ "$(sqlite3 "$tmp" 'PRAGMA integrity_check;')" != "ok" ]; then
    rm -f "$tmp"*; echo "백업 파일 무결성 검사 실패 — 복원하지 않아요" >&2; return 1
  fi
  rm -f "$tmp-wal" "$tmp-shm"

  if [ -f "$DB_FILE" ]; then
    safety=$(snapshot_db pre-restore) || { rm -f "$tmp"; return 1; }
    log "복원 전 지금 DB → $safety"
  fi

  log "서버 멈춤"
  stop_server
  mv -f "$tmp" "$DB_FILE"
  rm -f "$DB_FILE-wal" "$DB_FILE-shm"
  if [ -n "$photos" ]; then
    rsync -a --delete "$photos/" "$PHOTO_DIR/"
    log "사진 ← $photos"
  fi
  log "DB ← $src"
  start_server || return 1
  if healthy ""; then
    log "복원 끝 — 서버 떴어요"
  else
    log "복원했는데 서버가 안 떠요 — logs/server.log를 보세요"; notify "복원 뒤 서버가 안 떠요"; return 1
  fi
}

main "$@"
exit $?
