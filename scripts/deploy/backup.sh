#!/bin/bash
# 하루던전 매일 백업 (docs/OPERATIONS.md) — systemd 타이머 pob-backup.timer가 매일 새벽에 부른다.
#   운영 DB 스냅샷(온라인 백업 → 무결성 검사 → 지운 글자 비우기 → gzip) → backups/daily/
#   광장 사진 스냅샷(바뀌지 않은 파일은 전날 것과 하드링크) → backups/photos/<때>/
#   둘을 backups/tmp에 모아 사진 줄마다 파일이 있고 크기가 맞는지 본 뒤에만 제자리로 옮기고 표식 둘을 적는다: 마지막 정상 쌍의 때
#   (backups/last-photo-pair, 치우기가 이것을 남긴다)와 성공(state/last-backup.json). 모자라면 실패로 끝나고 앞의 정상 쌍과 두 표식은 그대로다
#   부르는 쪽이 POB_BACKUP_MADE에 파일을 주면, 다 놓고 나서 맨 끝에 이번 쌍의 때를 거기 적는다 — 표식은 다른 백업이 옮겼을 수도 있다(restore.sh ready)
#   KEEP_DAILY일을 넘기기 전에 지운다(lib.sh drop_old_backups) — 지운 기록·사진도 그 안에 백업에서 사라진다(개인정보 처리방침과 같게 둘 것)

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local b="$POB_HOME/backups" db photos last pair staged at
  # 먼저 — 아래 백업이 실패해도 기간이 찬 것은 지운다. 이것이 안 되면 백업도 실패로 끝내 알린다: 묵은 백업이 말없이 쌓이지 않게
  drop_old_backups || { log "묵은 백업을 치우지 못함"; notify "묵은 백업을 치우지 못함"; return 1; }
  exec 8> "$STATE/backup.lock"
  flock -w 60 8 || { log "다른 백업이 도는 중"; return 1; }
  stage=$(mktemp -d "$b/tmp/daily.XXXXXXXX") || return 1
  trap 'rm -rf -- "$stage"' EXIT
  staged=$(snapshot_db "tmp/${stage##*/}") || { log "DB 백업 실패"; notify "매일 백업 실패"; return 1; }
  db="$b/daily/${staged##*/}"
  at="${db##*/haru-}"; at="${at%.sqlite.gz}"
  [[ ! -e "$db" && ! -e "$b/photos/$at" ]] || { log "같은 시각의 백업이 이미 있어요"; return 1; }

  photos="$b/photos/$at"
  if [ -d "$PHOTO_DIR" ]; then
    pair=$(photo_snapshot latest) || return 1
    last="${pair:+$b/photos/${pair#* }}"
    rsync -a --delete ${last:+--link-dest="$last"} "$PHOTO_DIR/" "$stage/photos/" || { log "사진 백업 실패"; notify "사진 백업 실패"; return 1; }
  else mkdir "$stage/photos" || return 1; fi # 사진 폴더가 아직 없는 서버 — DB에도 사진이 없어야 아래 검사를 지난다
  echo "$at" > "$stage/pair" || return 1
  photo_snapshot verify "$staged" "$stage/photos" || { log "DB와 사진 사본 불일치"; notify "사진 백업 검증 실패"; return 1; }

  printf '{"at":"%s","db":"%s","photos":"%s"}\n' "$(now)" "$db" "$photos" > "$stage/status" || return 1
  mv -T "$staged" "$db" || return 1
  log "DB → $db"
  mv -T "$stage/photos" "$photos" && mv -T "$stage/pair" "$b/last-photo-pair" || return 1
  log "사진 → $photos ($(find "$photos" -type f | wc -l)장)"
  mv -T "$stage/status" "$STATE/last-backup.json" || return 1

  prune "$POB_HOME/backups/pre-restore" "$KEEP_PRE_DEPLOY" 'haru-*.sqlite.gz'
  write_status || return 1
  [ -z "$POB_BACKUP_MADE" ] || echo "$at" > "$POB_BACKUP_MADE"
}

main "$@"
exit $?
