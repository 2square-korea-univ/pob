#!/bin/bash
# 하루던전 백업 복원 (docs/OPERATIONS.md) — 앱을 멈추고, 지금 DB를 pre-restore로 한 번 더 떠 두고, 바꾸고, 다시 켠다.
#
#   restore.sh <backups/…/haru-….sqlite.gz> [사진 스냅샷 폴더 backups/photos/<때>]
#
# 사진 폴더를 주면 광장 사진도 그 날로 맞춘다(DB와 같은 날 것을 고를 것 — 사진 행은 DB에 있다).
# 백업 파일이 무결성 검사를 통과하지 못하면 아무것도 바꾸지 않는다. 지금 DB가 깨져 뜰 수 없으면 파일째 옮겨 두고 복원한다.

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local src="$1" photos="$2" tmp safety broken="" ext compose_file="$LIVE_COMPOSE"
  [ -f "$src" ] || { echo "사용: restore.sh <백업 .sqlite.gz> [사진 스냅샷 폴더]" >&2; return 2; }
  [ -z "$photos" ] || [ -d "$photos" ] || { echo "사진 스냅샷 폴더가 없어요: $photos" >&2; return 2; }
  [ -f "$compose_file" ] || { echo "도는 배포가 없어요 ($compose_file)" >&2; return 2; }

  tmp="$POB_HOME/backups/tmp/restore-$(stamp).sqlite"
  case "$src" in
    *.gz) gunzip -c "$src" > "$tmp" ;;
    *) cp "$src" "$tmp" ;;
  esac || return 1
  chown "$APP_UID:$APP_UID" "$tmp"
  if [ "$(as_app sqlite3 "$tmp" 'PRAGMA integrity_check;')" != "ok" ]; then
    rm -f "$tmp"*; echo "백업 파일 무결성 검사 실패 — 복원하지 않아요" >&2; return 1
  fi
  rm -f "$tmp-wal" "$tmp-shm"

  if [ -f "$DB_FILE" ]; then
    if safety=$(snapshot_db pre-restore); then
      log "복원 전 지금 DB → $safety"
    else
      broken="$POB_HOME/backups/pre-restore/broken-$(stamp).sqlite"
      log "지금 DB를 뜰 수 없어요(깨졌거나 자리가 없음) — 앱을 멈춘 뒤 파일째 $broken 으로 옮겨요"
    fi
  fi

  log "앱 멈춤"
  POB_TAG="$(live_tag)" compose "$compose_file" stop app
  if [ -n "$broken" ]; then
    for ext in "" -wal -shm; do [ ! -f "$DB_FILE$ext" ] || mv "$DB_FILE$ext" "$broken$ext" || return 1; done
  fi
  mv -f "$tmp" "$DB_FILE"
  rm -f "$DB_FILE-wal" "$DB_FILE-shm"
  if [ -n "$photos" ]; then
    rsync -a --delete --chown="$APP_UID:$APP_UID" "$photos/" "$PHOTO_DIR/"
    log "사진 ← $photos"
  fi
  log "DB ← $src"
  POB_TAG="$(live_tag)" compose "$compose_file" start app
  if healthy "$compose_file" ""; then
    log "복원 끝 — 앱이 떴어요"
  else
    log "복원했는데 앱이 안 떠요 — docker compose -p pob logs app"; notify "복원 뒤 앱이 안 떠요"; return 1
  fi
}

main "$@"
exit $?
