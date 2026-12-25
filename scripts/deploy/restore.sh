#!/bin/bash
# 하루던전 백업 복원 (docs/OPERATIONS.md) — 앱을 멈추고, 지금 DB와 사진을 pre-restore로 떠 두고, 백업을 푼
# 준비본에 지금까지 지운 계정과 광장 상태(고친 글·지운 사진·내린 사진·숨기기·지우기·정지)를 옮기고, 없는 사진 파일을 채운다.
# 빠진 것이 없을 때만 준비본으로 바꾸고 다시 켠다. 모자라면 아무것도 바꾸지 않고 지금 DB로 다시 켠다(끝 코드 1).
#
#   restore.sh [--incomplete] <backups/…/haru-….sqlite.gz> [사진 스냅샷 폴더 backups/photos/<때>]
#   restore.sh --photos [사진 스냅샷 폴더]     DB는 두고 지금 DB의 사진 가운데 파일이 없는 것만 채운다
#
# 사진은 복원할 DB에 줄이 있고 파일이 없는 것만 채운다. 준 폴더에서 먼저 찾고, 없으면 남은 백업 사진에서 찾는다.
# 그 백업 뒤에 지우거나 내린 사진은 줄이 빠지므로 파일도 돌아오지 않는다. 있는 파일도 백업도 지우지 않는다.
# 파일이 없다고 줄을 지우지 않는다. 폴더가 이상하거나(마운트가 빠짐 등) 그 사진이 어디에도 없으면 멈춘다.
# --incomplete: 백업 뒤에 지운 계정·사진을 다 알 수 없거나(지금 DB가 깨짐·없음, 계보가 다른 백업) 사진 파일을 끝내 못 찾아도 이어 간다.
# 지금 DB에 없는 글은 숨기고, 알 수 없는 사진과 파일 없는 사진은 확인 전으로 둔다. 끝난 복원이 아니므로 끝 코드는 4다.
# 백업 파일이 무결성 검사를 통과하지 못하면 아무것도 바꾸지 않는다. 지금 DB가 깨져 뜰 수 없으면 파일째 옮겨 두고 복원한다.

# 지금 DB의 광장 상태를 복원할 DB에 옮긴다. 한 번에 다 되거나 아무것도 바뀌지 않는다. 옮긴 수를 한 줄로 찍는다.
#   carry_decisions <복원할 DB> <지금 DB, 없으면 빈 값> whole|part [trusted]
# part는 지금 DB가 성하지 않을 때 — 거기 없는 사진을 뺀 것으로 보지 않는다. trusted는 지금 DB가 앱이 믿던 그 파일일 때.
# 표나 칸이 없는 옛 DB면 그것만 건너뛴다.
# 0: 백업 뒤에 지운 것을 빠짐없이 옮겼다. 5: 옮겼지만 백업에만 있는 계정·사진이 그 뒤에 지운 것인지 알 수 없다.
# 지금 DB에 없는 글은 어느 쪽이든 지우지 않고 숨긴다.
carry_decisions() {
  as_app python3 -I - "$@" <<'PY'
import sqlite3, sys
from datetime import datetime, timezone

target, current, whole, trusted = sys.argv[1], sys.argv[2], sys.argv[3] == 'whole', 'trusted' in sys.argv[4:]
db = sqlite3.connect(target, isolation_level=None)
db.execute('PRAGMA journal_mode = DELETE')
db.execute('PRAGMA foreign_keys = ON')
db.execute('PRAGMA secure_delete = ON')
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
    values = {c: c for c in names}
    if 'review_gate' in columns(table):
        # 사진 확인을 거친 줄이라는 표시 — 없으면 DB가 넣기를 거절한다 (server/src/db/index.ts). 확인했는지는 아래에서 따로 맞춘다
        values['review_gate'] = '1'
    return run(f'''INSERT OR IGNORE INTO main.{table} ({', '.join(values)})
                   SELECT {', '.join(values.values())} FROM cur.{table} WHERE {only}{parents}''')

def one(sql):
    return (db.execute(sql).fetchone() or [None])[0]

def marked(kinds, column):
    """지운 것의 표식이 있는 번호 (server/src/db/schema.ts goneMarks)"""
    sides = [side for side in ('main', 'cur') if columns('gone_marks', side)]
    return ' OR '.join(f"EXISTS (SELECT 1 FROM {side}.gone_marks WHERE mark = substr({column}, 1, 18) AND {kinds})" for side in sides) or '0'

def erase(accounts):
    """계정의 모든 줄을 지운다 — 그 번호가 든 줄과, 그 줄을 가리키는 줄까지 (server/src/game/accountDelete.ts와 같은 결과)"""
    tables = [name for (name,) in db.execute("SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite~_%' ESCAPE '~'")]
    for table in tables:
        for column in columns(table):
            db.executemany(f'INSERT OR IGNORE INTO doomed SELECT ?, rowid FROM main."{table}" WHERE "{column}" = ?', [(table, a) for a in accounts])
    links = [(table, fk) for table in tables for fk in db.execute(f'PRAGMA main.foreign_key_list("{table}")').fetchall()]
    while sum(run(f'''INSERT OR IGNORE INTO doomed SELECT ?, rowid FROM main."{table}" WHERE "{fk[3]}" IN
                       (SELECT "{fk[4]}" FROM main."{fk[2]}" WHERE rowid IN (SELECT id FROM doomed WHERE tab = ?))''', table, fk[2])
              for table, fk in links):
        pass
    db.execute('PRAGMA defer_foreign_keys = ON')
    for table in tables:
        run(f'DELETE FROM main."{table}" WHERE rowid IN (SELECT id FROM doomed WHERE tab = ?)', table)

done = dict.fromkeys(('지운 계정', '뒤에 바뀐 글', '지운 사진', '내린 사진', '숨긴 글', '지운 글', '정지', '지금 DB에 없는 글'), 0)
db.execute('PRAGMA temp_store = MEMORY')
db.execute('CREATE TEMP TABLE later(id PRIMARY KEY)') # 백업 뒤에 바뀐 글
db.execute('CREATE TEMP TABLE doomed(tab, id, PRIMARY KEY (tab, id))')
stray = len(db.execute('PRAGMA main.foreign_key_check').fetchall())
db.execute('BEGIN IMMEDIATE')

# 표식이 생기기 전의 백업이면 표와 트리거부터 만든다 — 지금까지의 표식을 잃지 않고, 앞 버전이 뜬 동안 지우는 것도 적히게
for (name, sql) in db.execute("SELECT name, sql FROM cur.sqlite_master WHERE name IN ('gone_marks', 'plaza_photos_gone', 'users_gone') ORDER BY type").fetchall():
    if not one(f"SELECT 1 FROM main.sqlite_master WHERE name = '{name}'") and columns('users') and columns('plaza_photos'):
        db.execute(sql)

# 계보가 같으면 백업에 있고 지금 DB에 없는데 표식도 없는 계정·사진은 지운 것이 아니다 — 백업을 잘못 골랐다가 되돌리는 것이다
origin = "SELECT mark FROM {}.gone_marks WHERE kind = 'origin'"
has_marks = bool(columns('gone_marks') and columns('gone_marks', 'cur'))
known = bool(has_marks and whole and trusted and one(origin.format('cur')) and one(origin.format('cur')) == one(origin.format('main')))
if has_marks:
    run('''INSERT INTO main.gone_marks (mark, kind) SELECT mark, kind FROM cur.gone_marks WHERE kind <> 'origin'
           ON CONFLICT (mark) DO UPDATE SET kind = excluded.kind WHERE kind = 'draft' ''')
    if whole and trusted:
        run("DELETE FROM main.gone_marks WHERE kind = 'origin'")
        run("INSERT INTO main.gone_marks (mark, kind) SELECT mark, kind FROM cur.gone_marks WHERE kind = 'origin'")
if columns('users'):
    deleted = marked("kind = 'account'", 'u.id')
    accounts = [id for (id,) in db.execute(f'SELECT id FROM main.users AS u WHERE {deleted}')]
    done['지운 계정'] = len(accounts)
    erase(accounts)

if shared('plaza_members'):
    run('''UPDATE main.plaza_members AS m SET (suspended_until, suspended_reason) =
             (SELECT suspended_until, suspended_reason FROM cur.plaza_members WHERE user_id = m.user_id)
           WHERE user_id IN (SELECT user_id FROM cur.plaza_members)''')
    add_missing('plaza_members', 'suspended_until IS NOT NULL')
    done['정지'] = db.execute("SELECT count(*) FROM main.plaza_members WHERE suspended_until > ?",
                            (datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S'),)).fetchone()[0]

posts = shared('plaza_posts')
if posts:
    gone = "(SELECT id FROM cur.plaza_posts WHERE moderation = 'removed')"
    if 'updated_at' in posts:
        # 쓴 사람이 고친 때를 먼저 견준다 — 숨기기만 해도 바뀌는 updated_at은 고친 때를 적지 않던 앞 버전을 위해서다.
        # 백업을 잘못 골랐다가 되돌릴 때는 복원할 쪽이 더 나중일 수 있다. 그때는 그대로 둔다
        def when(side, name):
            edited = f'coalesce({name}.edited_at, {name}.created_at)' if 'edited_at' in columns('plaza_posts', side) else f'{name}.created_at'
            return f'({edited}, {name}.updated_at)'
        done['뒤에 바뀐 글'] = run(f'''INSERT INTO later SELECT p.id FROM main.plaza_posts AS p JOIN cur.plaza_posts AS c ON c.id = p.id
            WHERE p.moderation <> 'removed' AND c.moderation <> 'removed' AND {when('cur', 'c')} > {when('main', 'p')}''')
    if 'hidden_reason' in posts:
        run(f'''UPDATE main.plaza_posts AS p SET (moderation, hidden_reason, hidden_at) =
                 (SELECT moderation, hidden_reason, hidden_at FROM cur.plaza_posts WHERE id = p.id)
               WHERE moderation <> 'removed' AND id IN (SELECT id FROM cur.plaza_posts) AND id NOT IN {gone}''')
    # 마감은 다시 열 수 없다
    if 'closed_at' in posts:
        run('''UPDATE main.plaza_posts AS p SET closed_at = (SELECT closed_at FROM cur.plaza_posts WHERE id = p.id)
               WHERE closed_at IS NULL AND id IN (SELECT id FROM cur.plaza_posts)''')
    # 지운 글은 쓴 내용도 비운 그대로 옮긴다
    for table in ('plaza_photos', 'plaza_rejected_photos'):
        if 'post_id' in columns(table):
            run(f'DELETE FROM main.{table} WHERE post_id IN {gone}')
    names = ', '.join(c for c in posts if c not in ('id', 'closed_at'))
    run(f'''UPDATE main.plaza_posts AS p SET ({names}) = (SELECT {names} FROM cur.plaza_posts WHERE id = p.id)
           WHERE id IN {gone} OR id IN (SELECT id FROM later)''')
if 'hidden_reason' in columns('plaza_posts'):
    # 지금 DB에 없는 글은 그 사이 운영자가 숨기거나 지웠는지 알 수 없다 — 지우지 않고 숨긴다
    unknown = 'id NOT IN (SELECT id FROM cur.plaza_posts)' if posts else '1'
    done['지금 DB에 없는 글'] = run(f'''UPDATE main.plaza_posts SET moderation = 'hidden', hidden_reason = 'restore', hidden_at = ?
           WHERE moderation = 'visible' AND {unknown}''', datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z'))
    done['숨긴 글'] = one("SELECT count(*) FROM main.plaza_posts WHERE moderation = 'hidden'") - done['지금 DB에 없는 글']
    done['지운 글'] = one("SELECT count(*) FROM main.plaza_posts WHERE moderation = 'removed'")

if columns('plaza_photos'):
    if columns('plaza_rejected_photos', 'cur'):
        done['내린 사진'] = db.execute('SELECT count(*) FROM cur.plaza_rejected_photos').fetchone()[0]
        add_missing('plaza_rejected_photos')
        run('DELETE FROM main.plaza_photos WHERE id IN (SELECT id FROM cur.plaza_rejected_photos)')
    # 뒤에 바뀐 글은 붙은 사진도 지금 것으로
    if 'post_id' in shared('plaza_photos'):
        now_attached = '(SELECT id FROM cur.plaza_photos WHERE post_id IN (SELECT id FROM later))'
        run(f'''UPDATE main.plaza_photos AS p SET (post_id, position) = (SELECT post_id, position FROM cur.plaza_photos WHERE id = p.id)
               WHERE id IN {now_attached}''')
        add_missing('plaza_photos', f'id IN {now_attached}')
        if whole:
            done['지운 사진'] += run(f'DELETE FROM main.plaza_photos WHERE post_id IN (SELECT id FROM later) AND id NOT IN {now_attached}')
        deleted = marked("(kind = 'photo' OR (kind = 'draft' AND p.post_id IS NULL))", 'p.id')
        done['지운 사진'] += run(f'DELETE FROM main.plaza_photos AS p WHERE {deleted}')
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

if len(db.execute('PRAGMA main.foreign_key_check').fetchall()) > stray:
    raise SystemExit('가리키는 줄이 없는 줄이 생겼어요')
if not known:
    for name, table in (('알 수 없는 계정', 'users'), ('알 수 없는 사진', 'plaza_photos')):
        if columns(table):
            absent = f'id NOT IN (SELECT id FROM cur.{table})' if columns(table, 'cur') else '1'
            done[name] = one(f'SELECT count(*) FROM main.{table} WHERE {absent}')
db.execute('COMMIT')
print(', '.join(f'{name} {n}' for name, n in done.items()))
sys.exit(0 if known or (whole and not done.get('알 수 없는 계정') and not done.get('알 수 없는 사진')) else 5)
PY
}

# DB에 줄이 있는 사진 가운데 파일이 없거나 크기가 다른 것을 채운다. 한 줄로 알린다.
#   fill_photos match   <DB> <준 폴더>  <uid> ''                              준 폴더에 이 DB의 사진이 한 장이라도 있는지
#   fill_photos restore <DB> <사진 폴더> <uid> <지금 DB, 못 읽으면 빈 값> <찾을 폴더>…
#   fill_photos fill    <DB> <사진 폴더> <uid> '' <찾을 폴더>…                  지금 DB에 바로
# 0 모두 있음, 4 어디에도 없는 사진이 있음(줄은 남기고, restore면 준비본에서 확인 전으로 둔다), 3 폴더가 이상함.
# 백업은 root로 읽고, 사진 폴더는 앱 사용자로만 만진다 — 폴더를 앱이 읽고 쓸 수 있는지도 이것으로 안다. 있던 파일은 새 파일로
# 갈아 끼우므로 하드링크로 묶인 백업은 바뀌지 않는다.
fill_photos() {
  python3 -I - "$@" <<'PHOTOS'
import errno, os, sqlite3, stat, sys, tempfile

mode, db_path, folder, uid, current, *places = sys.argv[1:]
uid = int(uid)
is_root = os.getuid() == 0

def act_as(who):
    if is_root:
        os.seteuid(0)
        os.setegid(who)
        os.seteuid(who)

def stop(why):
    print(why)
    sys.exit(3)

def photos_in(path):
    db = sqlite3.connect(path)
    try:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'plaza_photos'").fetchone():
            return {}
        found = {}
        for key, mime, size in db.execute('SELECT id, mime, bytes FROM plaza_photos'):
            name = key + ('.png' if mime == 'image/png' else '.jpg')
            if os.path.basename(name) != name:
                stop('사진 번호가 이상해요')
            found[name] = (key, size)
        return found
    finally:
        db.close()

def read(place, name, size):
    """크기가 맞는 보통 파일이면 (내용, 고친 때), 없으면 None. 그 밖의 오류는 던진다"""
    try:
        with open(os.open(os.path.join(place, name), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as file:
            info = os.fstat(file.fileno())
            data = file.read(size + 1) if stat.S_ISREG(info.st_mode) else b''
            return (data, info.st_mtime_ns) if len(data) == size else None
    except OSError as error:
        if error.errno in (errno.ENOENT, errno.ENOTDIR, errno.ELOOP):
            return None
        raise

if is_root:
    os.setgroups([])
act_as(uid)
needed = photos_in(db_path)

if mode == 'match':
    act_as(0)
    if needed and not any(read(folder, name, size) for name, (_, size) in needed.items()):
        stop('한 장도 없음')
    sys.exit(0)

known = photos_in(current) if current else {}
try:
    there = set(os.listdir(folder))
except FileNotFoundError:
    if mode == 'fill':
        stop('사진 폴더가 없어요')
    there = set()
except OSError as error:
    stop(f'사진 폴더를 읽지 못해요: {error.strerror}')

def usable(name, size):
    try:
        return name in there and read(folder, name, size) is not None
    except PermissionError:
        return False # 아래에서 root로 읽어 앱의 것으로 다시 놓는다
    except OSError as error:
        stop(f'사진 폴더를 읽지 못해요: {error.strerror}')

have = {name for name, (_, size) in {**known, **needed}.items() if usable(name, size)}
if needed and known and not have.intersection(known):
    stop(f'지금 DB에 사진이 {len(known)}장 있는데 폴더에는 앱이 읽을 수 있는 것이 한 장도 없어요')

filled, missing, unread = 0, [], set()
for name, (key, size) in needed.items():
    if name in have:
        continue
    act_as(0)
    found = None
    for place in (folder, *places):
        try:
            found = found or read(place, name, size)
        except OSError:
            unread.add(place)
    act_as(uid)
    if not found:
        missing.append(key)
        continue
    temp = None
    try:
        os.makedirs(folder, exist_ok=True)
        handle, temp = tempfile.mkstemp(prefix='.restore-', dir=folder)
        with open(handle, 'wb') as file:
            file.write(found[0])
            file.flush()
            os.fchmod(handle, 0o644)
            os.fsync(handle)
        os.utime(temp, ns=(found[1], found[1]))
        os.replace(temp, os.path.join(folder, name))
    except OSError as error:
        if temp and os.path.lexists(temp):
            os.unlink(temp)
        stop(f'사진 폴더에 쓰지 못해요: {error.strerror}')
    filled += 1

if missing and mode == 'restore':
    db = sqlite3.connect(db_path)
    if any(column[1] == 'review' for column in db.execute('PRAGMA table_info(plaza_photos)')):
        with db:
            db.executemany("UPDATE plaza_photos SET review = 'pending', reviewed_at = NULL WHERE id = ?", [(key,) for key in missing])
    db.close()
print(f'사진 {len(needed)}장 가운데 채움 {filled}, 어디에도 없음 {len(missing)}'
      + (f' (읽지 못한 폴더 {len(unread)}곳)' if unread else '')
      + (': ' + ' '.join(missing[:20]) + (' …' if len(missing) > 20 else '') if missing else ''))
sys.exit(4 if missing else 0)
PHOTOS
}

# 믿는 DB 파일의 표 — 앱이 켤 때 견주는 값 (server/src/plaza/photoGate.ts markOf)
db_mark() { stat -c '%i-%W' "$DB_FILE"; }

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local only_photos="" incomplete=""
  case "$1" in --photos) only_photos=1; shift ;; --incomplete) incomplete=1; shift ;; esac
  local src="$1" photos="$2" tmp safety="" broken="" current="" ext compose_file="$LIVE_COMPOSE" back entries cards new_users new_entries
  local trusted="$PHOTO_DIR.trusted-db" trust="" carried="" kept found rc doubt="" lacking=""
  local places=("$POB_HOME"/backups/photos/*/ "$POB_HOME"/backups/pre-restore/haru-*-photos/)
  [ -z "$only_photos" ] || { photos="$src"; src="$DB_FILE"; }
  [ -f "$src" ] || { echo "사용: restore.sh [--incomplete] <백업 .sqlite.gz> [사진 스냅샷 폴더] | --photos [사진 스냅샷 폴더]" >&2; return 2; }
  [ -z "$photos" ] || [ -d "$photos" ] || { echo "사진 스냅샷 폴더가 없어요: $photos" >&2; return 2; }
  [ -f "$compose_file" ] || { echo "도는 배포가 없어요 ($compose_file)" >&2; return 2; }

  # 배포와 겹치지 않게 — 멈춘 사이 타이머가 앱을 띄우면 바꾸기 전 파일에 계속 쓴다. deploy.sh가 부를 때는 이미 잡고 있다
  if [ -z "$POB_DEPLOY_LOCKED" ]; then
    exec 9> "$STATE/deploy.lock"
    flock -w 60 9 || { echo "배포가 도는 중이에요 — 끝난 뒤 다시 ($POB_HOME/logs/deploy.log)" >&2; return 1; }
  fi

  if [ -n "$only_photos" ]; then
    found=$(fill_photos fill "$DB_FILE" "$PHOTO_DIR" "$APP_UID" '' ${photos:+"$photos"} "${places[@]}"); rc=$?
    log "${found:-사진을 채우지 못했어요}"
    return $(( rc != 0 ))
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
  if [ -n "$photos" ] && ! fill_photos match "$tmp" "$photos" "$APP_UID" '' > /dev/null; then
    rm -f "$tmp"*; echo "이 백업의 사진이 한 장도 없는 폴더예요: $photos — 경로를 보세요. 폴더를 빼면 남은 백업 사진에서 찾아요" >&2; return 2
  fi
  rm -f "$tmp-wal" "$tmp-shm"

  trap '' HUP INT PIPE # 여기부터는 SSH가 끊겨도 끝까지 간다 — 중간에 멈추면 앱이 내려간 채 남는다
  log "앱 멈춤"
  save_app_log
  app_compose() { POB_TAG="$(live_tag)" compose "$compose_file" "$@"; }
  # 아직 DB를 바꾸지 않았을 때 — 지금 DB로 다시 켠다. 까닭을 고친 뒤 같은 명령을 다시 부르면 된다
  give_up() {
    rm -f "$tmp"*
    if [ -f "$DB_FILE" ]; then
      log "$1 — 복원하지 않았어요. DB는 그대로이고 앱을 다시 켜요"
      app_compose start app
      healthy "$compose_file" "" || log "앱이 안 떠요 — docker compose -p pob logs app"
    else
      log "$1 — 복원하지 않았어요. 지금 DB가 없어서 앱은 꺼 둬요. 켜면 빈 DB로 시작해요"
    fi
    notify "복원을 멈췄어요. DB는 그대로예요"
    return 1
  }
  # 앱이 도는 채로 파일을 바꾸면 앱은 지워진 옛 파일에 계속 쓴다
  if ! app_compose stop app || [ -n "$(app_compose ps -q --status running app)" ]; then
    rm -f "$tmp"; log "앱을 멈추지 못했어요 — 아무것도 바꾸지 않았어요"; app_compose start app; return 1
  fi

  # 멈춘 뒤에 뜬다 — 끝까지 받은 기록이 모두 들어가게
  if [ -f "$DB_FILE" ] && safety=$(snapshot_db pre-restore); then
    current="$DB_FILE"
    log "복원 전 지금 DB → $safety"
    [ "$(cat "$trusted" 2>/dev/null)" != "$(db_mark)" ] || trust=trusted
    carried=$(carry_decisions "$tmp" "$DB_FILE" whole $trust); rc=$?
    case $rc in 0) ;; 5) doubt="이 백업에만 있는 계정이나 사진이 그 뒤에 지운 것인지 알 수 없어요" ;;
      *) give_up "지금까지의 상태를 준비본에 옮기지 못했어요"; return 1 ;; esac
    log "준비본에 지금까지의 상태를 옮김: $carried"
    # 지우거나 내려도 표식이 남지 않는 것은 되살아난다 — 세어 알리기만 한다
    back=$(as_app sqlite3 -separator ' ' "$tmp" "ATTACH '$DB_FILE' AS cur;
      SELECT (SELECT count(*) FROM entries WHERE id IN (SELECT id FROM cur.deleted_entries)),
             (SELECT count(*) FROM feed_posts WHERE id NOT IN (SELECT id FROM cur.feed_posts)),
             (SELECT count(*) FROM cur.users WHERE id NOT IN (SELECT id FROM main.users)),
             (SELECT count(*) FROM cur.entries WHERE id NOT IN (SELECT id FROM main.entries));" 2>/dev/null) \
      && read -r entries cards new_users new_entries <<< "$back" \
      && log "되살아나는 것: 이 백업 뒤에 지운 기록 $entries, 내린 공유 카드 $cards / 사라지는 것: 새 계정 $new_users, 새 기록 $new_entries" \
      || log "되살아나는 것을 세지 못했어요 — 이 백업 뒤에 지운 기록이 있는지 손으로 보세요"
  else
    # 지금 DB가 없거나 깨졌다. 읽히는 만큼만 옮긴다
    doubt="지금 DB를 읽지 못해 이 백업 뒤에 지운 계정과 사진을 알 수 없어요"
    { [ -f "$DB_FILE" ] && carried=$(carry_decisions "$tmp" "$DB_FILE" part 2>/dev/null); [ $? = 5 ]; } \
      || { carried=$(carry_decisions "$tmp" '' part); [ $? = 5 ]; } || { give_up "준비본을 만들지 못했어요"; return 1; }
    log "준비본에 지금 DB에서 읽히는 만큼 옮김: $carried"
  fi
  if [ -n "$doubt" ]; then
    [ -n "$incomplete" ] || { give_up "$doubt. 그래도 되돌려야 하면 restore.sh --incomplete로 — 지금 DB에 없는 글은 숨고 사진은 확인 전으로 돌아가요"; return 1; }
    lacking="$doubt"
  fi

  # 앱은 DB에 줄이 없는 사진을 지운다 — 이 백업 뒤에 올라온 것도. 백업을 잘못 골랐을 때 되살릴 수 있게 떠 둔다
  if [ -d "$PHOTO_DIR" ]; then
    kept="${safety:-$POB_HOME/backups/pre-restore/haru-$(stamp).sqlite.gz}"; kept="${kept%.sqlite.gz}-photos"
    cp -al "$PHOTO_DIR" "$kept" 2>/dev/null || { rm -rf "$kept"; cp -a "$PHOTO_DIR" "$kept"; } \
      && log "복원 전 사진 → $kept" || { rm -rf "$kept"; log "지금 사진을 떠 두지 못했어요 — 이 백업 뒤에 올라온 사진은 앱이 치워요"; }
  fi
  # DB를 바꾸기 전에 — 폴더가 이상하거나 없는 사진이 있으면 여기서 멈춘다
  found=$(fill_photos restore "$tmp" "$PHOTO_DIR" "$APP_UID" "$current" ${photos:+"$photos"} "${places[@]}")
  case $? in
    0) log "$found" ;;
    4) [ -n "$incomplete" ] || { give_up "$found. 파일을 찾아 사진 폴더로 주거나, 못 찾으면 지금 앱에서 plaza photo-no <사진>으로 내리고 다시 하세요. 둘 다 안 되면 restore.sh --incomplete"; return 1; }
       log "$found"; lacking="${lacking:+$lacking }파일을 찾지 못한 사진이 있어요 — 찾으면 restore.sh --photos <폴더>, 못 찾으면 plaza photo-no <사진>" ;;
    *) give_up "${found:-사진 파일을 확인하지 못했어요} ($PHOTO_DIR). 마운트와 소유자를 보고 다시 하세요. 폴더가 맞는데 사진이 모두 없어진 것이면 restore.sh --photos <폴더>로 먼저 채우세요"; return 1 ;;
  esac

  intact "$tmp" || { give_up "준비본이 무결성 검사를 통과하지 못했어요"; return 1; }

  if [ -f "$DB_FILE" ] && [ -z "$current" ]; then
    broken="$POB_HOME/backups/pre-restore/broken-$(stamp).sqlite"
    log "지금 DB를 뜰 수 없어요(깨졌거나 자리가 없음) — 파일째 $broken 으로 옮겨요"
    for ext in "" -wal -shm; do
      [ ! -f "$DB_FILE$ext" ] || mv "$DB_FILE$ext" "$broken$ext" || { log "옮기지 못했어요 — 여기서 멈춰요. 앱은 꺼져 있어요"; return 1; }
    done
  fi
  rm -f "$DB_FILE-wal" "$DB_FILE-shm" # 옛 WAL이 새 DB에 섞이지 않게 먼저 지운다 (내용은 위 사본에 있다)
  mv -f "$tmp" "$DB_FILE" || { give_up "DB를 바꾸지 못했어요"; return 1; }
  # 적지 않으면 앱이 켜지며 확인했던 사진을 모두 확인 전으로 돌리고 새 계보로 바꾼다
  if [ -n "$trust" ] && [ -z "$doubt" ]; then db_mark > "$trusted" && chown "$APP_UID:$APP_UID" "$trusted"
  else log "확인했던 광장 사진은 모두 다시 확인해야 보여요 (plaza queue)"; fi
  log "DB ← $src"
  app_compose start app
  if healthy "$compose_file" ""; then
    [ -n "$lacking" ] || { log "복원 끝 — 앱이 떴어요"; return 0; }
    log "앱은 떴지만 복원이 끝난 것은 아니에요: $lacking"; notify "모자란 채로 복원했어요 — 로그를 보세요"; return 4
  else
    log "복원했는데 앱이 안 떠요 — docker compose -p pob logs app"; notify "복원 뒤 앱이 안 떠요"; return 1
  fi
}

main "$@"
exit $?
