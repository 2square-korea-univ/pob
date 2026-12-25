#!/bin/bash
# 하루던전 백업 복원 (docs/OPERATIONS.md) — 앱을 멈추고, 지금 DB와 사진을 pre-restore로 떠 두고, 지금까지의 광장 결정
# (내린 사진·숨기기·지우기·정지)을 백업에 옮기고, 바꾸고, 다시 켠다.
#
#   restore.sh <backups/…/haru-….sqlite.gz> [사진 스냅샷 폴더 backups/photos/<때>]
#
# 사진 폴더를 주면 거기 있던 광장 사진을 되살린다(DB와 같은 날 것을 고를 것 — 사진 행은 DB에 있다). 지금 있는 사진은
# 지우지 않는다. DB에 줄이 없는 사진은 앱이 켜지며 치운다.
# 광장 결정을 옮기지 못했으면 확인했던 사진도 모두 확인 전으로 돌아간다 — 앱이 켜질 때 스스로 한다(server/src/plaza/photoGate.ts).
# 백업 파일이 무결성 검사를 통과하지 못하면 아무것도 바꾸지 않는다. 지금 DB가 깨져 뜰 수 없으면 파일째 옮겨 두고 복원한다.

# 지금 DB의 광장 결정을 복원할 DB에 옮긴다. 한 번에 다 되거나 아무것도 바뀌지 않는다. 옮긴 수를 한 줄로 찍는다.
#   carry_decisions <복원할 DB> <지금 DB> whole|part
# part는 지금 DB가 성하지 않을 때 — 거기 없는 것을 지운 것으로 보지 않는다. 표나 칸이 없는 옛 DB면 그것만 건너뛴다.
carry_decisions() {
  as_app python3 -I - "$@" <<'PY'
import sqlite3, sys
from datetime import datetime, timezone

target, current, whole = sys.argv[1], sys.argv[2], sys.argv[3] == 'whole'
db = sqlite3.connect(target, isolation_level=None)
db.execute('PRAGMA journal_mode = DELETE')
db.execute('PRAGMA foreign_keys = ON')
db.execute('ATTACH ? AS cur', (current,))

def columns(table, schema='main'):
    return [row[1] for row in db.execute(f'PRAGMA {schema}.table_info({table})')]

def shared(table):
    now = columns(table, 'cur')
    return [c for c in columns(table) if c in now]

def run(sql, *args):
    return db.execute(sql, args).rowcount

def add_missing(table, only='1'):
    names = shared(table)
    if not names:
        return 0
    # 가리키는 줄(사람·글)이 복원할 DB에 없으면 옮기지 않는다
    parents = ''.join(f' AND ({fk[3]} IS NULL OR {fk[3]} IN (SELECT {fk[4]} FROM main.{fk[2]}))'
                      for fk in db.execute(f'PRAGMA main.foreign_key_list({table})').fetchall())
    names = ', '.join(names)
    return run(f'INSERT OR IGNORE INTO main.{table} ({names}) SELECT {names} FROM cur.{table} WHERE {only}{parents}')

done = dict.fromkeys(('내린 사진', '숨긴 글', '지운 글', '정지', '지운 계정의 글'), 0)
db.execute('BEGIN IMMEDIATE')

if shared('plaza_members'):
    run('''UPDATE main.plaza_members AS m SET (suspended_until, suspended_reason) =
             (SELECT suspended_until, suspended_reason FROM cur.plaza_members WHERE user_id = m.user_id)
           WHERE user_id IN (SELECT user_id FROM cur.plaza_members)''')
    add_missing('plaza_members', 'suspended_until IS NOT NULL')
    done['정지'] = db.execute("SELECT count(*) FROM main.plaza_members WHERE suspended_until > ?",
                            (datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S'),)).fetchone()[0]

if shared('plaza_posts'):
    gone = "(SELECT id FROM cur.plaza_posts WHERE moderation = 'removed')"
    if 'hidden_reason' in shared('plaza_posts'):
        run(f'''UPDATE main.plaza_posts AS p SET (moderation, hidden_reason, hidden_at) =
                 (SELECT moderation, hidden_reason, hidden_at FROM cur.plaza_posts WHERE id = p.id)
               WHERE moderation <> 'removed' AND id IN (SELECT id FROM cur.plaza_posts) AND id NOT IN {gone}''')
        # 글은 계정을 지울 때만 사라진다. 계정은 운영자가 보고 다시 지운다 — 그때까지 글을 숨겨 둔다
        if whole and columns('users', 'cur'):
            done['지운 계정의 글'] = run('''UPDATE main.plaza_posts SET moderation = 'hidden', hidden_reason = 'restore', hidden_at = ?
                   WHERE moderation <> 'removed' AND user_id NOT IN (SELECT id FROM cur.users)''',
                datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z'))
    # 지운 글은 쓴 내용도 비운 그대로 옮긴다
    for table in ('plaza_photos', 'plaza_rejected_photos'):
        if columns(table):
            run(f'DELETE FROM main.{table} WHERE post_id IN {gone}')
    names = ', '.join(c for c in shared('plaza_posts') if c != 'id')
    run(f'''UPDATE main.plaza_posts AS p SET ({names}) = (SELECT {names} FROM cur.plaza_posts WHERE id = p.id) WHERE id IN {gone}''')
    done['숨긴 글'] = db.execute("SELECT count(*) FROM main.plaza_posts WHERE moderation = 'hidden'").fetchone()[0] - done['지운 계정의 글']
    done['지운 글'] = db.execute("SELECT count(*) FROM main.plaza_posts WHERE moderation = 'removed'").fetchone()[0]

if columns('plaza_photos'):
    if columns('plaza_rejected_photos', 'cur'):
        done['내린 사진'] = db.execute('SELECT count(*) FROM cur.plaza_rejected_photos').fetchone()[0]
        add_missing('plaza_rejected_photos')
        run('DELETE FROM main.plaza_photos WHERE id IN (SELECT id FROM cur.plaza_rejected_photos)')
    if 'review' in columns('plaza_photos'):
        if 'review' in columns('plaza_photos', 'cur'):
            run('''UPDATE main.plaza_photos AS p SET (review, reviewed_at) =
                     (SELECT review, reviewed_at FROM cur.plaza_photos WHERE id = p.id)
                   WHERE id IN (SELECT id FROM cur.plaza_photos)''')
            run("UPDATE main.plaza_photos SET review = 'pending', reviewed_at = NULL WHERE id NOT IN (SELECT id FROM cur.plaza_photos)")
        else:
            run("UPDATE main.plaza_photos SET review = 'pending', reviewed_at = NULL")

# 백업 뒤에 들어온 신고와 처리한 일
for table in ('plaza_reports', 'plaza_person_reports', 'plaza_ad_reports'):
    handled = ', '.join(c for c in ('resolved_at', 'resolution') if c in shared(table))
    if handled:
        run(f'''UPDATE main.{table} AS r SET ({handled}) = (SELECT {handled} FROM cur.{table} WHERE id = r.id)
               WHERE id IN (SELECT id FROM cur.{table} WHERE resolved_at IS NOT NULL)''')
        add_missing(table)
add_missing('plaza_moderation_log')
if 'active' in shared('plaza_ads'):
    run('UPDATE main.plaza_ads SET active = 0 WHERE id IN (SELECT id FROM cur.plaza_ads WHERE active = 0)')

db.execute('COMMIT')
print(', '.join(f'{name} {n}' for name, n in done.items()))
PY
}

# 믿는 DB 파일의 표 — 앱이 켤 때 견주는 값 (server/src/plaza/photoGate.ts markOf)
db_mark() { stat -c '%i-%W' "$DB_FILE"; }

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local src="$1" photos="$2" tmp safety broken="" ext compose_file="$LIVE_COMPOSE" back users entries cards posts new_users new_entries
  local trusted="$PHOTO_DIR.trusted-db" carried="" kept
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
  # 앱이 도는 채로 파일을 바꾸면 앱은 지워진 옛 파일에 계속 쓴다
  if ! app_compose stop app || [ -n "$(app_compose ps -q --status running app)" ]; then
    rm -f "$tmp"; log "앱을 멈추지 못했어요 — 아무것도 바꾸지 않았어요"; app_compose start app; return 1
  fi

  # 멈춘 뒤에 뜬다 — 끝까지 받은 기록이 모두 들어가게
  if [ -f "$DB_FILE" ]; then
    if safety=$(snapshot_db pre-restore); then
      log "복원 전 지금 DB → $safety"
      if carried=$(carry_decisions "$tmp" "$DB_FILE" whole); then
        log "지금까지의 광장 결정을 옮김: $carried"
        # 지금 DB의 "확인함"을 믿을 수 있을 때만 바꾼 DB도 믿는다
        [ "$(cat "$trusted" 2>/dev/null)" = "$(db_mark)" ] || carried=""
      else
        carried=""
        log "광장 결정을 옮기지 못했어요 — 이 백업 뒤에 숨기거나 지운 글과 정지는 손으로 다시 하세요"
      fi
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
      kept=$(carry_decisions "$tmp" "$DB_FILE" part 2>/dev/null) && log "읽히는 만큼 광장 결정을 옮김: $kept" \
        || log "광장 결정을 옮기지 못했어요 — 이 백업 뒤에 숨기거나 지운 글과 정지는 손으로 다시 하세요"
      broken="$POB_HOME/backups/pre-restore/broken-$(stamp).sqlite"
      log "지금 DB를 뜰 수 없어요(깨졌거나 자리가 없음) — 파일째 $broken 으로 옮겨요"
      for ext in "" -wal -shm; do
        [ ! -f "$DB_FILE$ext" ] || mv "$DB_FILE$ext" "$broken$ext" || { log "옮기지 못했어요 — 여기서 멈춰요. 앱은 꺼져 있어요"; return 1; }
      done
    fi
  fi
  # 앱은 DB에 줄이 없는 사진을 지운다 — 이 백업 뒤에 올라온 것도. 백업을 잘못 골랐을 때 되살릴 수 있게 떠 둔다
  if [ -d "$PHOTO_DIR" ]; then
    kept="${safety:-$POB_HOME/backups/pre-restore/haru-$(stamp).sqlite.gz}"; kept="${kept%.sqlite.gz}-photos"
    cp -al "$PHOTO_DIR" "$kept" 2>/dev/null || { rm -rf "$kept"; cp -a "$PHOTO_DIR" "$kept"; } \
      && log "복원 전 사진 → $kept" || { rm -rf "$kept"; log "지금 사진을 떠 두지 못했어요 — 이 백업 뒤에 올라온 사진은 앱이 치워요"; }
  fi
  rm -f "$DB_FILE-wal" "$DB_FILE-shm" # 옛 WAL이 새 DB에 섞이지 않게 먼저 지운다 (내용은 위 사본에 있다)
  mv -f "$tmp" "$DB_FILE" || { log "DB를 바꾸지 못했어요 — 지금 DB로 다시 켜요"; app_compose start app; return 1; }
  # 적지 않으면 앱이 켜지며 확인했던 사진을 모두 확인 전으로 돌린다
  if [ -n "$carried" ]; then db_mark > "$trusted" && chown "$APP_UID:$APP_UID" "$trusted"
  else log "확인했던 광장 사진은 모두 다시 확인해야 보여요 (plaza queue)"; fi
  if [ -n "$photos" ]; then
    rsync -a --chown="$APP_UID:$APP_UID" "$photos/" "$PHOTO_DIR/" && log "사진 ← $photos" || log "사진은 되돌리지 못했어요 — DB만 되돌려요"
  fi
  log "DB ← $src"
  app_compose start app
  if healthy "$compose_file" ""; then
    log "복원 끝 — 앱이 떴어요"
  else
    log "복원했는데 앱이 안 떠요 — docker compose -p pob logs app"; notify "복원 뒤 앱이 안 떠요"; return 1
  fi
}

main "$@"
exit $?
