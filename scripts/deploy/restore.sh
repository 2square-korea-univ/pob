#!/bin/bash
# 하루던전 백업 복원 (docs/OPERATIONS.md) — 앱을 멈추고, 지금 DB를 pre-restore로 떠 두고, 바꾸고, 다시 켠다.
#
#   restore.sh <backups/…/haru-….sqlite.gz> [사진 스냅샷 폴더 backups/photos/<때>]
#
# 사진 폴더를 주면 광장 사진도 그 날로 맞춘다(DB와 같은 날 것을 고를 것 — 사진 행은 DB에 있다).
# 백업 파일이 무결성 검사를 통과하지 못하면 아무것도 바꾸지 않는다. 지금 DB가 깨져 뜰 수 없으면 파일째 옮겨 두고 복원한다.

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local src="$1" photos="$2" tmp safety="" broken="" lost_age="" ext compose_file="$LIVE_COMPOSE" back users entries cards posts new_users new_entries
  [ -f "$src" ] || { echo "사용: restore.sh <백업 .sqlite.gz> [사진 스냅샷 폴더]" >&2; return 2; }
  [ -z "$photos" ] || [ -d "$photos" ] || { echo "사진 스냅샷 폴더가 없어요: $photos" >&2; return 2; }
  [ -f "$compose_file" ] || { echo "도는 배포가 없어요 ($compose_file)" >&2; return 2; }

  # 배포와 겹치지 않게 — 멈춘 사이 타이머가 앱을 띄우면 바꾸기 전 파일에 계속 쓴다. deploy.sh가 부를 때는 이미 잡고 있다
  if [ -z "$POB_DEPLOY_LOCKED" ]; then
    exec 9> "$STATE/deploy.lock"
    flock -w 60 9 || { echo "배포가 도는 중이에요 — 끝난 뒤 다시 ($POB_HOME/logs/deploy.log)" >&2; return 1; }
  fi

  tmp="$POB_HOME/backups/tmp/restore-$(stamp).sqlite"
  case "$src" in
    *.gz) gunzip -c "$src" > "$tmp" ;;
    *) cp "$src" "$tmp" ;;
  esac || { rm -f "$tmp"; return 1; }
  chown "$APP_UID:$APP_UID" "$tmp"
  if [ "$(as_app sqlite3 "$tmp" 'PRAGMA integrity_check;')" != "ok" ]; then
    rm -f "$tmp"*; echo "백업 파일 무결성 검사 실패 — 복원하지 않아요" >&2; return 1
  fi
  rm -f "$tmp-wal" "$tmp-shm"

  trap '' HUP INT PIPE # 여기부터는 SSH가 끊겨도 끝까지 간다 — 중간에 멈추면 앱이 내려간 채 남는다
  log "앱 멈춤"
  save_app_log
  app_compose() { POB_TAG="$(live_tag)" compose "$compose_file" "$@"; }
  # start로 켜면 외부로 가는 길이 켜진 채 만든 옛 컨테이너가 그대로 다시 돈다 (lib.sh stay_home_without_consent)
  app_start() { stay_home_without_consent "$(live_commit)" "$compose_file" && app_compose up -d --no-deps app; }
  # 앱이 도는 채로 파일을 바꾸면 앱은 지워진 옛 파일에 계속 쓴다
  if ! app_compose stop app || [ -n "$(app_compose ps -q --status running app)" ]; then
    rm -f "$tmp"; log "앱을 멈추지 못했어요 — 아무것도 바꾸지 않았어요"; app_start; return 1
  fi

  # 멈춘 뒤에 뜬다 — 끝까지 받은 기록이 모두 들어가게
  if [ -f "$DB_FILE" ]; then
    if safety=$(snapshot_db pre-restore); then
      log "복원 전 지금 DB → $safety"
      # 이 백업을 뜬 뒤에 지운 것은 되살아난다 — 세어 알리기만 한다. 지금 DB에 없는 까닭이 지워서인지 깨져서인지 여기서는 모른다
      back=$(as_app sqlite3 -separator ' ' "$tmp" "ATTACH '$DB_FILE' AS cur;
        SELECT (SELECT count(*) FROM users WHERE id NOT IN (SELECT id FROM cur.users)),
               (SELECT count(*) FROM entries WHERE id IN (SELECT id FROM cur.deleted_entries)),
               (SELECT count(*) FROM feed_posts WHERE id NOT IN (SELECT id FROM cur.feed_posts)),
               (SELECT count(*) FROM plaza_posts WHERE moderation <> 'removed' AND id IN (SELECT id FROM cur.plaza_posts WHERE moderation = 'removed')),
               (SELECT count(*) FROM cur.users WHERE id NOT IN (SELECT id FROM main.users)),
               (SELECT count(*) FROM cur.entries WHERE id NOT IN (SELECT id FROM main.entries));" 2>/dev/null) \
        && read -r users entries cards posts new_users new_entries <<< "$back" \
        && log "되살아나는 것: 이 백업 뒤에 지운 계정 $users, 지운 기록 $entries, 내린 공유 카드 $cards, 운영자가 지운 광장 글 $posts / 사라지는 것: 새 계정 $new_users, 새 기록 $new_entries" \
        || log "되살아나는 것을 세지 못했어요 — 이 백업 뒤에 지운 계정이 있는지 손으로 보세요"
    else
      broken="$POB_HOME/backups/pre-restore/broken-$(stamp).sqlite"
      log "지금 DB를 뜰 수 없어요(깨졌거나 자리가 없음) — 파일째 $broken 으로 옮겨요"
      for ext in "" -wal -shm; do
        [ ! -f "$DB_FILE$ext" ] || mv "$DB_FILE$ext" "$broken$ext" || { log "옮기지 못했어요 — 여기서 멈춰요. 앱은 꺼져 있어요"; return 1; }
      done
    fi
  fi
  # 나이 구간은 백업이 아니라 지금 것이 맞다 — 만 14세 미만을 고른 사람이 고르기 전으로 돌아가면 보호가 풀린다
  if [ -n "$safety" ] && as_app sqlite3 -bail "$tmp" "ATTACH '$DB_FILE' AS cur;
      UPDATE main.users SET (age_band, age_band_set_at) = (SELECT c.age_band, c.age_band_set_at FROM cur.users c WHERE c.id = main.users.id)
        WHERE id IN (SELECT c.id FROM cur.users c WHERE c.age_band IS NOT NULL);" 2>/dev/null; then
    log "나이 구간은 백업 것 대신 지금 것을 남겼어요"
  else
    lost_age=1
    log "지금 나이 구간을 옮기지 못했어요 — 이 백업 뒤에 고른 사람은 고르지 않은 것으로 돌아가요"
  fi
  # 외부 AI 동의도 지금 것이 맞다 — 백업 뒤에 거둔 동의가 되살아나면 묻지 않고 보내게 된다. 지금 것이나 나이를 옮길 수 없으면
  # 비운다. 답한 적이 없는 것이 되어 다음에 보내기 전에 다시 묻는다. 지금 답이 없는 자료(기록, 셀카)는 백업의 마지막 답이 거절일 때만 남긴다
  if [ -n "$(as_app sqlite3 "$tmp" "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ai_consents';")" ]; then
    if [ -n "$safety" ] && [ -z "$lost_age" ] && as_app sqlite3 -bail "$tmp" "ATTACH '$DB_FILE' AS cur; BEGIN;
        DELETE FROM main.ai_consents WHERE granted = 1 OR (user_id, scope) IN (SELECT user_id, scope FROM cur.ai_consents)
          OR id NOT IN (SELECT max(id) FROM main.ai_consents GROUP BY user_id, scope);
        INSERT INTO main.ai_consents (user_id, scope, granted, version, answer_id, created_at)
          SELECT user_id, scope, granted, version, answer_id, created_at FROM cur.ai_consents WHERE user_id IN (SELECT id FROM main.users) ORDER BY id;
        COMMIT;" 2>/dev/null; then
      log "외부 AI 동의는 백업 것 대신 지금 것을 남겼어요 — 지금 답이 없는 사람에게는 다시 물어요"
    elif as_app sqlite3 "$tmp" 'DELETE FROM ai_consents;'; then
      log "지금 동의를 옮기지 못해 비웠어요 — 모두 다음에 보내기 전에 다시 물어요"
    else
      rm -f "$tmp"*; log "백업의 동의를 비우지 못했어요 — 복원하지 않아요"
      [ -z "$broken" ] || { log "지금 DB는 $broken 에 있어요. 앱은 꺼져 있어요"; return 1; }
      app_start; return 1
    fi
  else
    log "외부 AI 동의를 묻기 전의 백업이에요 — 동의와 이상한 결과 알림은 남지 않아요. 모두 다음에 보내기 전에 다시 물어요"
  fi
  # 이상한 AI 결과 알림은 둘을 합친다 — 백업 뒤에 온 것도, 백업을 잘못 골라 pre-restore로 다시 되돌릴 때 지금 DB에 없는 것도
  # 남게. 둘 다 있으면 처리한 것은 지금 것을 따르되, 지금 DB에 이야기나 그림이 없어 닫은 것은 열어 둔다. 내린 이야기의 옛 글이 백업에
  # 있으면 다시 연다. 닫은 알림에는 어느 것이었는지를 남기지 않는다 (server/src/ai/reports.ts)
  if [ -n "$safety" ] && [ -n "$(as_app sqlite3 "$tmp" "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ai_reports';")" ]; then
    if back=$(as_app sqlite3 -bail "$tmp" "ATTACH '$DB_FILE' AS cur; BEGIN;
        UPDATE main.ai_reports SET (status, handled_at) = (SELECT status, handled_at FROM cur.ai_reports WHERE id = main.ai_reports.id)
          WHERE id IN (SELECT id FROM cur.ai_reports)
            AND id NOT IN (SELECT r.id FROM main.ai_reports r JOIN main.adventures a ON a.id = r.adventure_id
              WHERE (r.status = 'removed' AND a.generated_by = 'mock') OR (r.status = 'open' AND a.id NOT IN (SELECT id FROM cur.adventures)))
            AND id NOT IN (SELECT r.id FROM main.ai_reports r JOIN main.avatars a ON r.image_key IN (a.image_key, a.coat_key)
              WHERE r.status = 'open' AND NOT EXISTS (SELECT 1 FROM cur.avatars c WHERE r.image_key IN (c.image_key, c.coat_key)));
        INSERT INTO main.ai_reports SELECT * FROM cur.ai_reports
          WHERE user_id IN (SELECT id FROM main.users) AND id NOT IN (SELECT id FROM main.ai_reports);
        UPDATE main.ai_reports SET adventure_id = NULL WHERE adventure_id NOT IN (SELECT id FROM main.adventures);
        UPDATE main.ai_reports SET status = 'open', handled_at = NULL WHERE status = 'removed'
          AND adventure_id IN (SELECT id FROM main.adventures WHERE generated_by <> 'mock');
        SELECT changes();
        UPDATE main.ai_reports SET adventure_id = NULL WHERE status = 'closed';
        UPDATE main.ai_reports SET image_key = NULL WHERE status <> 'open'; COMMIT;" 2>/dev/null); then
      [ "$back" = 0 ] || log "내렸던 AI 이야기 ${back}개가 옛 글로 돌아왔어요 — 이상한 AI 결과 알림에 다시 열어 두었으니 다시 내려 주세요"
    else
      log "이상한 AI 결과 알림을 옮기지 못했어요 — 백업의 알림이 보여요"
    fi
  fi
  rm -f "$DB_FILE-wal" "$DB_FILE-shm" # 옛 WAL이 새 DB에 섞이지 않게 먼저 지운다 (내용은 위 사본에 있다)
  mv -f "$tmp" "$DB_FILE" || { log "DB를 바꾸지 못했어요 — 지금 DB로 다시 켜요"; app_start; return 1; }
  if [ -n "$photos" ]; then
    rsync -a --delete --chown="$APP_UID:$APP_UID" "$photos/" "$PHOTO_DIR/" && log "사진 ← $photos" || log "사진은 되돌리지 못했어요 — DB만 되돌려요"
  fi
  log "DB ← $src"
  app_start
  if healthy "$compose_file" ""; then
    log "복원 끝 — 앱이 떴어요"
  else
    log "복원했는데 앱이 안 떠요 — docker compose -p pob logs app"; notify "복원 뒤 앱이 안 떠요"; return 1
  fi
}

main "$@"
exit $?
