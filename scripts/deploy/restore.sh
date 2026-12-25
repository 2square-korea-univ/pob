#!/bin/bash
# 하루던전 백업 복원 (docs/OPERATIONS.md) — 바깥 공개를 닫고(lib.sh close_public) 앱을 멈추고, 지금 DB와 사진을 pre-restore로 떠 두고,
# 백업을 푼 준비본에 지금까지 지운 계정과 광장 상태(고친 글·지운 사진·내린 사진·숨기기·지우기·정지)와 닉네임 묶음을 옮기고, 없는 사진 파일을 채운다.
# 빠진 것이 없을 때만 준비본으로 바꾼다. 모자라면 아무것도 바꾸지 않는다. 어느 쪽이든 앱은 안에서만 닿게 켜고 공개는 닫아 둔다.
#
#   restore.sh [--incomplete] <backups/…/haru-….sqlite.gz> [사진 스냅샷 폴더 backups/photos/<때>]
#   restore.sh --photos [사진 스냅샷 폴더]     DB는 두고 지금 DB의 사진 가운데 파일이 없는 것만 채운다
#   restore.sh --close [까닭]                 DB는 두고 공개만 닫는다. 앱은 안에서 계속 돈다
#   restore.sh --check                        공개를 다시 열어도 되는지 본다 (앱·DB·사진·지운 것·새 백업)
#   restore.sh --open [--incomplete]          같은 것을 보고, 모두 맞을 때만 연다. 공개가 다시 열리는 길은 이것뿐이다
#
# 복원의 끝 코드: 0 끝남 | 4 모자란 채 복원 | 1 끝내지 못함(DB는 그대로. 바꾼 뒤에 앱만 안 뜨면 "복원했는데"라고 적는다)
#               2 시작하지 않음(경로·백업 파일이 틀림, 배포가 도는 중 — 아무것도 건드리지 않아 공개도 그대로)
# 0·4·1과 도중에 죽은 때는 모두 공개가 닫혀 있다.
#
# 사진은 복원할 DB에 줄이 있고 파일이 없는 것만 채운다. 준 폴더에서 먼저 찾고, 없으면 남은 백업 사진에서 찾는다.
# 그 백업 뒤에 지우거나 내린 사진은 줄이 빠지므로 파일도 돌아오지 않는다. 있는 파일도 백업도 지우지 않는다.
# 파일이 없다고 줄을 지우지 않는다. 폴더가 이상하거나(마운트가 빠짐 등) 그 사진이 어디에도 없으면 멈춘다.
# 백업 뒤에 지운 것의 근거(지금 DB의 표식, server/src/db/goneMarks.ts)가 하나라도 비면 백업에만 있는 계정·사진을 믿지 않고 멈춘다.
# 지운 기록과 내린 공유 카드는 골라 빼지 못하므로, 되살아날 수 있으면 멈춘다.
# --incomplete: 위 까닭으로 멈췄거나 사진 파일을 끝내 못 찾아도 이어 간다. 지금 DB에 없는 글과 카드는 숨기고, 알 수 없는 사진과
# 파일 없는 사진은 확인 전으로 둔다. --open에 주면 그 모자란 것을 확인했다는 뜻이다.
# 백업 파일이 무결성 검사를 통과하지 못하면 시작하지 않는다. 지금 DB가 깨져 뜰 수 없으면 파일째 옮겨 두고 복원한다.

# 지금 DB의 광장 상태를 복원할 DB에 옮긴다. 한 번에 다 되거나 아무것도 바뀌지 않는다. 옮긴 수를 한 줄로 찍는다.
#   carry_decisions <복원할 DB> <지금 DB, 없으면 빈 값> whole|part [trusted|replaced]
# part는 지금 DB가 성하지 않을 때 — 거기 없는 사진을 뺀 것으로 보지 않는다. trusted는 지금 DB가 앱이 쓰던 그 파일일 때, replaced는 앱이 쓰던
# 파일이 아닌 것으로 바뀌어 있을 때.
# 표나 칸이 없는 옛 DB면 그것만 건너뛴다.
# 0: 백업 뒤에 지운 것을 빠짐없이 옮겼다. 5: 옮겼지만 백업 뒤에 지운 계정·사진을 다 알 수 없다. 6: 계정·사진은 빠짐없지만, 백업 뒤에
# 지웠을 수 있는 기록이나 내렸을 수 있는 공유 카드가 되살아나거나, 지운 계정의 닉네임 묶음을 옮길 표가 없다. 그 카드와 지금 DB에 없는
# 글은 지우지 않고 숨긴다.
carry_decisions() {
  as_app python3 -I - "$@" <<'PY'
import sqlite3, sys
from datetime import datetime, timezone

target, current, whole = sys.argv[1], sys.argv[2], sys.argv[3] == 'whole'
trusted, replaced = 'trusted' in sys.argv[4:], 'replaced' in sys.argv[4:]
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

def one(sql, *args):
    return (db.execute(sql, args).fetchone() or [None])[0]

def marked(kind, column):
    """지운 것의 표식이 있는 번호 (server/src/db/schema.ts goneMarks)"""
    sides = [side for side in ('main', 'cur') if columns('gone_marks', side)]
    return '(' + (' OR '.join(f"substr({column}, 1, 18) IN (SELECT mark FROM {side}.gone_marks WHERE kind = '{kind}')" for side in sides) or '0') + ')'

def only_here(table, which='1'):
    """백업에만 있고 지금 DB에 없는 줄의 조건"""
    return f'({which})' + (f' AND id NOT IN (SELECT id FROM cur.{table})' if columns(table, 'cur') else '')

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

# 표식이 생기기 전의 백업이면 표와 트리거부터 만든다 — 앞 버전이 뜬 동안 지우는 것도 적히게
for name, table, sql in db.execute('''SELECT name, tbl_name, sql FROM cur.sqlite_master WHERE name IN
        ('gone_marks', 'users_gone', 'plaza_photos_gone', 'entries_gone', 'feed_posts_gone') ORDER BY type''').fetchall():
    if (name == table or columns(table)) and not one('SELECT 1 FROM main.sqlite_master WHERE name = ?', name):
        db.execute(sql)

# 계보가 같고, 이 백업이 뜬 뒤의 순번이 지금 DB에 하나도 비지 않고 있어야 지운 것을 다 안다. 기한이 지나 치웠으면 순번이 빈다 —
# 날짜는 보지 않는다. 다 알면, 백업에만 있는데 표식이 없는 계정·사진은 지운 것이 아니다: 백업을 잘못 골랐다가 되돌리는 것이다
has_marks = bool(columns('gone_marks') and columns('gone_marks', 'cur'))
origins = [has_marks and one(f"SELECT mark FROM {side}.gone_marks WHERE kind = 'origin'") for side in ('main', 'cur')]
same = bool(origins[0]) and origins[0] == origins[1]
then, now = [one(f"SELECT seq FROM {side}.sqlite_sequence WHERE name = 'gone_marks'") or 0 if has_marks else 0 for side in ('main', 'cur')]
known = (same and whole and trusted and then <= now
         and one('SELECT count(*) FROM cur.gone_marks WHERE seq > ?', then) == now - then)

def settled(kind):
    """백업 뒤에 그런 일이 한 번도 없었다"""
    return known and not one('SELECT 1 FROM cur.gone_marks WHERE seq > ? AND kind = ?', then, kind)

if columns('users'):
    accounts = [id for (id,) in db.execute(f"SELECT id FROM main.users AS u WHERE {marked('account', 'u.id')}")]
    done['지운 계정'] = len(accounts)
    erase(accounts)

# 지운 계정이 쓰던 닉네임의 묶음 — 비교값과 원래 기한 그대로 (server/src/social/nicknames.ts holdErasedNicknames).
# 닉네임이 생기기 전 백업에는 옮길 표가 없다. 여기서 만들면 앱의 마이그레이션이 깨진다
erased_name = 'user_id IS NULL AND until IS NOT NULL'
names_held = one(f'SELECT count(*) FROM cur.nickname_holds WHERE {erased_name}') if columns('nickname_holds', 'cur') else 0
names_lost = 0 if columns('nickname_holds') else names_held
if names_held and not names_lost:
    run(f'''INSERT INTO main.nickname_holds (nickname_key, until) SELECT nickname_key, until FROM cur.nickname_holds WHERE {erased_name}
            ON CONFLICT (nickname_key) DO UPDATE SET until = max(until, excluded.until) WHERE {erased_name}''')
done['지운 계정의 닉네임 묶음'] = names_held - names_lost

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
        done['지운 사진'] += run(f'''DELETE FROM main.plaza_photos AS p
            WHERE {marked('photo', 'p.id')} OR (p.post_id IS NULL AND {marked('draft', 'p.id')})''')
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

# 공유 카드 — 데모 카드(기록 번호가 없다)는 사람이 올린 것이 아니다
shared_card = 'adventure_id IS NOT NULL'
if 'visibility' in shared('feed_posts'):
    run('''UPDATE main.feed_posts AS f SET visibility = (SELECT visibility FROM cur.feed_posts WHERE id = f.id)
           WHERE id IN (SELECT id FROM cur.feed_posts WHERE visibility <> 'public')''')
if 'visibility' in columns('feed_posts') and not settled('card'):
    run(f"UPDATE main.feed_posts SET visibility = 'restore' WHERE visibility = 'public' AND {only_here('feed_posts', shared_card)}")

if len(db.execute('PRAGMA main.foreign_key_check').fetchall()) > stray:
    raise SystemExit('가리키는 줄이 없는 줄이 생겼어요')
if whole:
    for name, table in (('사라지는 새 계정', 'users'), ('사라지는 새 기록', 'entries')):
        if shared(table):
            done[name] = one(f'SELECT count(*) FROM cur.{table} WHERE id NOT IN (SELECT id FROM main.{table})')

unsure = {name: 0 if sure or not columns(table) else one(f'SELECT count(*) FROM main.{table} WHERE {only_here(table, which)}')
          for name, table, which, sure in (('알 수 없는 계정', 'users', '1', known), ('알 수 없는 사진', 'plaza_photos', '1', known),
                                           ('지웠을 수 있는 기록', 'entries', '1', settled('record')),
                                           ('내렸을 수 있는 카드', 'feed_posts', shared_card, settled('card')))}
people, photos, records, cards = unsure.values()
unsure['옮기지 못한 닉네임 묶음'] = names_lost
# 앱이 쓰던 파일이 바뀌어 있거나 같은 계보의 이 백업보다 옛것이면, 빠진 것이 없어 보여도 지금 DB 자체를 믿을 수 없다
code = 5 if not whole or replaced or (same and then > now) or people or photos else 6 if records or cards or names_lost else 0
if code:
    done.update(unsure)

if has_marks and whole and trusted:
    # 순번까지 그대로 잇는다 — 위에서 이 DB의 줄을 빼며 적힌 것은 지금 DB에 이미 있는 것이다
    run('DELETE FROM main.gone_marks')
    run('INSERT INTO main.gone_marks (seq, mark, kind, gone_at) SELECT seq, mark, kind, gone_at FROM cur.gone_marks')
    run("DELETE FROM main.sqlite_sequence WHERE name = 'gone_marks'")
    run("INSERT INTO main.sqlite_sequence (name, seq) VALUES ('gone_marks', ?)", now)
elif has_marks:
    run("INSERT INTO main.gone_marks (mark, kind, gone_at) SELECT mark, kind, gone_at FROM cur.gone_marks WHERE kind <> 'origin'")
if code == 5 and columns('gone_marks'):
    run("DELETE FROM main.gone_marks WHERE kind = 'origin'") # 앱이 켜지며 새 계보를 시작한다
db.execute('COMMIT')
print(', '.join(f'{name} {n}' for name, n in done.items()))
sys.exit(code)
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

# 놓인 DB에 지우거나 내린 것이 남아 있으면 그 수를, 없으면 사람이 볼 것의 수를 찍는다. 0 없음, 1 남아 있음
look_over() {
  as_app python3 -I - "$1" <<'LOOK'
import sqlite3, sys

db = sqlite3.connect(sys.argv[1])

def count(table, where):
    try:
        return db.execute(f'SELECT count(*) FROM {table} WHERE {where}').fetchone()[0]
    except sqlite3.OperationalError as error:
        if 'no such' in str(error): # 표나 칸이 없는 옛 DB
            return 0
        raise

def say(numbers):
    print(', '.join(f'{name} {n}' for name, n in numbers.items()))

def gone(kind):
    return f"substr(id, 1, 18) IN (SELECT mark FROM gone_marks WHERE kind = '{kind}')"

removed = "(SELECT id FROM plaza_posts WHERE moderation = 'removed')"
left = {'지운 계정': count('users', gone('account')),
        '지운 사진': count('plaza_photos', f"{gone('photo')} OR post_id IN {removed}"),
        '내린 사진': count('plaza_photos', 'id IN (SELECT id FROM plaza_rejected_photos)'),
        '지운 글의 내용': count('plaza_posts', "moderation = 'removed' AND (title <> '' OR body <> '' OR contact <> '')")}
if any(left.values()):
    say(left)
    sys.exit(1)
say({'확인 전 사진': count('plaza_photos', "review = 'pending' AND post_id IS NOT NULL"),
     '복원으로 숨긴 글': count('plaza_posts', "moderation = 'hidden' AND hidden_reason = 'restore'"),
     '복원으로 숨긴 공유 카드': count('feed_posts', "visibility = 'restore'"),
     '처리 전 신고': sum(count(table, 'resolved_at IS NULL') for table in ('plaza_reports', 'plaza_person_reports', 'plaza_ad_reports')),
     '가리키는 줄이 없는 줄': len(db.execute('PRAGMA foreign_key_check').fetchall())})
LOOK
}

# 두 표식이 모두 이 때($1)의 쌍을 가리키고 그 DB와 사진 폴더가 그 자리에 있는가. 성공 표식은 DB와 사진의 경로를 따로 본다
marked() {
  python3 - "$POB_HOME/backups" "$STATE/last-backup.json" "$1" <<'PY'
import json, sys
from pathlib import Path
backups, status, at = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
db, photos = backups / 'daily' / f'haru-{at}.sqlite.gz', backups / 'photos' / at
try:
    record = json.loads(status.read_text())
    good = ((backups / 'last-photo-pair').read_text().strip() == at and Path(record['db']) == db and Path(record['photos']) == photos
            and db.is_file() and photos.is_dir())
except (OSError, KeyError, TypeError, ValueError):
    good = False
sys.exit(0 if good else 1)
PY
}

# 공개를 다시 열어도 되는지 하나씩 본다. 걸린 것이 있으면 1. 앱은 안에서만 다시 켠다.
# 백업은 부를 때마다 새로 뜬다 — 닫은 뒤에 올린 버전과 마이그레이션, 그 사이의 삭제와 사진 확인이 모두 든 것을 두고 연다
ready() {
  local accepted="$1" phase at gap out made code pair bad=""
  ok() { printf '  맞음  %s\n' "$1"; }
  no() { printf '  걸림  %s\n' "$1"; bad=1; }
  phase=$(closed_line 1); at=$(closed_line 2); gap=$(closed_line 5)
  echo "공개가 닫혀 있어요 — $(closed_line 3) (${phase:-단계를 모름}, ${at:-때를 모름})"
  case "$phase" in
    done|incomplete|stopped|failed|manual) ;;
    restoring) [ "$(closed_line 4)" = "$(db_mark "$DB_FILE")" ] || { gap="복원이 DB를 바꾸다 끊겼어요 — 같은 복원 명령을 다시 하세요"; accepted=""; } ;;
    *) gap="어디까지 했는지 알 수 없어요 — 복원을 다시 하세요"; accepted="" ;;
  esac
  if [ -z "$gap" ]; then ok "모자란 채 놓인 DB가 아님"
  elif [ -n "$accepted" ]; then printf '  확인  %s\n' "$gap"
  else no "$gap"; fi

  [ -f "$DB_FILE" ] || { no "DB가 없어요"; return 1; }
  # 다시 켠다 — 지금 놓인 DB 파일을 열게 하고, 그 파일을 믿는지도 앱이 스스로 보게 (server/src/plaza/photoGate.ts)
  app_compose restart app
  if healthy "$LIVE_COMPOSE" "$(live_commit)"; then ok "앱이 떴고 적어 둔 버전임 ($(live_commit))"
  else no "앱이 안 떠요 — docker compose -p $COMPOSE_PROJECT logs app"; return 1; fi
  if intact "$DB_FILE"; then ok "DB 무결성"; else no "DB가 깨졌어요"; fi
  if out=$(fill_photos fill "$DB_FILE" "$PHOTO_DIR" "$APP_UID" ''); then ok "$out"
  else no "${out:-사진 파일을 보지 못했어요} — restore.sh --photos <폴더>로 채우거나 plaza photo-no <사진>으로 내리세요"; fi
  # 이번에 부른 백업이 놓은 쌍이어야 한다. 표식만 보면 그사이 다른 백업이 놓은 것과 가리지 못하고, 때를 견주면 같은 초나 시계가 뒤로 맞춰진 서버에서
  # 틀린다. 그러면 닫아 둔 동안 확인하거나 내린 것이 사본에 없는 채 열린다. 그래서 이번 호출에만 준 영수증에 backup.sh가 적은 때로 두 표식을 본다
  made=$(mktemp "$POB_HOME/backups/tmp/made.XXXXXXXX")
  POB_BACKUP_MADE="$made" "$(dirname "$0")/backup.sh" 9>&- | sed 's/^/        /'
  code=${PIPESTATUS[0]}; pair=$(cat "$made" 2>/dev/null); rm -f "$made"
  if [ "$code" != 0 ]; then no "새 백업이 되지 않아요 — 위의 까닭을 고치세요"
  elif marked "$pair"; then ok "지금 뜬 백업이 DB와 사진까지 맞음 ($pair)"
  else no "새 백업이 되지 않아요 — 이번에 놓은 쌍과 두 표식이 맞지 않음. 다른 백업과 겹쳤을 수 있으니 다시 부르세요"; fi
  if out=$(look_over "$DB_FILE"); then ok "지운 계정·사진·글과 내린 사진이 남아 있지 않음"; printf '  사람이 볼 것: %s\n' "$out"
  else no "지우거나 내린 것이 남아 있어요: ${out:-DB를 읽지 못함}"; fi
  [ -z "$bad" ]
}

# --close. 이미 닫혀 있으면 앞의 단계와 까닭을 지우지 않고 마저 닫기만 한다 — 모자란 채 놓인 DB가 그냥 열리지 않게
close_now() {
  if is_closed; then shut_tunnel; else close_public manual "$1"; fi \
    || { log "공개를 닫지 못했어요 — docker compose -p $COMPOSE_PROJECT ps로 터널을 보고 멈춘 뒤 다시 하세요"; write_status; return 1; }
  write_status
  log "공개를 닫았어요 — $(closed_line 3) ($(closed_line 1)). 앱은 안에서만 닿아요. 여는 것은 restore.sh --open" | tee -a "$POB_HOME/logs/deploy.log"
}

# --check, --open
public_gate() {
  local action="$1" accepted="$2" tries
  if is_closed; then
    ready "$accepted" || { echo "아직 열 수 없어요 — 걸린 것을 고치고 다시 하세요"; return 1; }
    [ "$action" = --open ] || { echo "열 수 있어요 — 사람이 볼 것을 확인한 뒤 restore.sh --open${accepted:+ --incomplete}"; return 0; }
    [ -f "$TUNNEL_CONFIG" ] || mv "$TUNNEL_CONFIG.closed" "$TUNNEL_CONFIG" 2>/dev/null \
      || { echo "터널 설정이 없어 열지 못해요 — $TUNNEL_CONFIG 을 되돌려 놓고 다시 하세요"; return 1; }
    log "공개를 다시 엶 — $(closed_line 3)${accepted:+ / 확인한 것: $(closed_line 5)}" | tee -a "$POB_HOME/logs/deploy.log"
    rm -f "$CLOSED"
    write_status
  elif [ "$action" = --check ]; then
    echo "공개가 열려 있어요"; return 0
  fi
  # 열린 것으로 적혀 있어도 켠다 — 앞의 --open이 여기서 끊겼을 수 있다
  app_compose up -d --no-deps tunnel && sleep 3 && [ -n "$(app_compose ps -q --status running tunnel)" ] \
    || { log "터널이 안 떠요 — docker compose -p $COMPOSE_PROJECT logs tunnel"; return 1; }
  [ -n "$PUBLIC_URL" ] || { log "터널이 떴어요. 공개 주소(PUBLIC_URL)가 없어 밖에서 보지는 못했어요"; return 0; }
  for tries in 1 2 3 4 5 6 7 8 9 10; do
    curl -fsS -m 5 -o /dev/null "$PUBLIC_URL/api/health" 2>/dev/null && { log "공개 주소가 답해요: $PUBLIC_URL"; return 0; }
    [ "$tries" = 10 ] || sleep 3
  done
  log "터널은 떴는데 공개 주소가 답하지 않아요: $PUBLIC_URL — docker compose -p $COMPOSE_PROJECT logs tunnel"
  return 1
}

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local only_photos="" incomplete="" gate=""
  case "$1" in --photos) only_photos=1; shift ;; --check|--open|--close) gate="$1"; shift ;; esac
  case "$1" in --incomplete) incomplete=1; shift ;; esac
  local src="$1" photos="$2" tmp safety="" broken="" current="" ext compose_file="$LIVE_COMPOSE" why
  local trusted="$PHOTO_DIR.trusted-db" trust="" carried="" kept found rc doubt="" lacking="" hides
  local places=("$POB_HOME"/backups/photos/*/ "$POB_HOME"/backups/pre-restore/haru-*-photos/)
  [ -z "$only_photos" ] || { photos="$src"; src="$DB_FILE"; }
  [ -n "$gate" ] || [ -f "$src" ] || { echo "사용: restore.sh [--incomplete] <백업 .sqlite.gz> [사진 스냅샷 폴더] | --photos [사진 스냅샷 폴더] | --close [까닭] | --check | --open [--incomplete]" >&2; return 2; }
  [ -z "$photos" ] || [ -d "$photos" ] || { echo "사진 스냅샷 폴더가 없어요: $photos" >&2; return 2; }
  [ -f "$compose_file" ] || { echo "도는 배포가 없어요 ($compose_file)" >&2; return 2; }

  # 배포와 겹치지 않게 — 멈춘 사이 타이머가 앱을 띄우면 바꾸기 전 파일에 계속 쓴다. deploy.sh가 부를 때는 이미 잡고 있다
  if [ -z "$POB_DEPLOY_LOCKED" ]; then
    exec 9> "$STATE/deploy.lock"
    flock -w 60 9 || { echo "배포나 복원이 도는 중이에요 — 끝난 뒤 다시 ($POB_HOME/logs/deploy.log)" >&2; return 2; }
  fi
  app_compose() { POB_TAG="$(live_tag)" compose "$compose_file" "$@"; }

  [ "$gate" != --close ] || { src="${src:-운영자가 닫음}"; close_now "${src//$'\n'/ }"; return; }
  [ -z "$gate" ] || { public_gate "$gate" "$incomplete"; return; }

  if [ -n "$only_photos" ]; then
    found=$(fill_photos fill "$DB_FILE" "$PHOTO_DIR" "$APP_UID" '' ${photos:+"$photos"} "${places[@]}"); rc=$?
    log "${found:-사진을 채우지 못했어요}"
    return $(( rc != 0 ))
  fi

  tmp="$POB_HOME/backups/tmp/restore-$(stamp).sqlite"
  case "$src" in
    *.gz) gunzip -c "$src" > "$tmp" ;;
    *) cp "$src" "$tmp" ;;
  esac || { rm -f "$tmp"; echo "백업을 풀지 못했어요 — 복원하지 않아요" >&2; return 2; }
  chown "$APP_UID:$APP_UID" "$tmp"
  if [ "$(as_app sqlite3 "$tmp" 'PRAGMA integrity_check;')" != "ok" ]; then
    rm -f "$tmp"*; echo "백업 파일 무결성 검사 실패 — 복원하지 않아요" >&2; return 2
  fi
  if [ -n "$photos" ] && ! fill_photos match "$tmp" "$photos" "$APP_UID" '' > /dev/null; then
    rm -f "$tmp"*; echo "이 백업의 사진이 한 장도 없는 폴더예요: $photos — 경로를 보세요. 폴더를 빼면 남은 백업 사진에서 찾아요" >&2; return 2
  fi
  rm -f "$tmp-wal" "$tmp-shm"

  trap '' HUP INT PIPE # 여기부터는 SSH가 끊겨도 끝까지 간다 — 중간에 멈추면 앱이 내려간 채 남는다
  # 아직 DB를 바꾸지 않았을 때 — 지금 DB로 안에서만 다시 켠다. 까닭을 고친 뒤 같은 명령을 다시 부르면 된다
  give_up() {
    rm -f "$tmp"*
    mark_closed stopped "$why 멈춤: $1"
    if [ -f "$DB_FILE" ]; then
      log "$1 — 복원하지 않았어요. DB는 그대로이고, 앱을 안에서만 닿게 다시 켜요"
      app_compose start app
      healthy "$compose_file" "" || log "앱이 안 떠요 — docker compose -p $COMPOSE_PROJECT logs app"
    else
      log "$1 — 복원하지 않았어요. 지금 DB가 없어서 앱은 꺼 둬요. 켜면 빈 DB로 시작해요"
    fi
    log "공개는 닫혀 있어요. 고친 뒤 같은 명령을 다시 하세요. 복원을 그만두려면 restore.sh --open"
    write_status
    notify "복원을 멈췄어요. DB는 그대로이고 공개는 닫혀 있어요"
    return 1
  }
  why="복원 ${src##*/}"
  log "공개를 닫고 앱을 멈춤"
  save_app_log
  # 앱이 도는 채로 파일을 바꾸면 앱은 지워진 옛 파일에 계속 쓴다
  if ! close_public restoring "$why" app; then
    rm -f "$tmp"; mark_closed stopped "$why 멈춤: 터널이나 앱을 멈추지 못함"
    log "터널이나 앱을 멈추지 못했어요 — 복원하지 않았어요. DB는 그대로예요. docker compose -p $COMPOSE_PROJECT ps로 보고 멈춘 뒤 같은 명령을 다시 하세요"
    write_status
    notify "복원을 시작하지 못했어요 — 터널이나 앱이 멈추지 않아요"
    return 1
  fi

  # 멈춘 뒤에 뜬다 — 끝까지 받은 기록이 모두 들어가게
  if [ -f "$DB_FILE" ] && safety=$(snapshot_db pre-restore); then
    current="$DB_FILE"
    log "복원 전 지금 DB → $safety"
    if grep -qxF "$(db_mark "$DB_FILE")" "$trusted" 2>/dev/null; then trust=trusted; elif [ -s "$trusted" ]; then trust=replaced; fi
    carried=$(carry_decisions "$tmp" "$DB_FILE" whole $trust); rc=$?
    hides="지금 DB에 없는 글과 공유 카드는 숨고 사진은 확인 전으로 돌아가지만, 지운 계정과 기록이 되살아날 수 있어요"
    case $rc in 0) ;;
      5) doubt="이 백업 뒤에 지운 계정이나 사진을 다 알 수 없어요"
         [ "$trust" != replaced ] || doubt="지금 DB가 앱이 쓰던 파일이 아니라서 $doubt"
         trust="" ;;
      6) doubt="이 백업 뒤에 지웠을 수 있는 기록이나 내렸을 수 있는 공유 카드가 되살아나거나, 지운 계정의 닉네임 묶음이 풀려요"
         hides="그 카드는 숨고, 그 기록은 쓴 사람의 일지에 다시 나타나고, 그 닉네임은 누구나 쓸 수 있게 돼요" ;;
      *) give_up "지금까지의 상태를 준비본에 옮기지 못했어요"; return 1 ;; esac
    log "준비본에 지금까지의 상태를 옮김: $carried"
  else
    # 지금 DB가 없거나 깨졌다. 읽히는 만큼만 옮긴다
    doubt="지금 DB를 읽지 못해 이 백업 뒤에 지우거나 내린 것을 알 수 없어요"
    hides="지금 DB에서 읽히지 않는 글과 공유 카드는 숨고 사진은 확인 전으로 돌아가지만, 지운 계정과 기록이 되살아날 수 있어요"
    { [ -f "$DB_FILE" ] && carried=$(carry_decisions "$tmp" "$DB_FILE" part 2>/dev/null); [ $? = 5 ]; } \
      || { carried=$(carry_decisions "$tmp" '' part); [ $? = 5 ]; } || { give_up "준비본을 만들지 못했어요"; return 1; }
    log "준비본에 지금 DB에서 읽히는 만큼 옮김: $carried"
  fi
  if [ -n "$doubt" ]; then
    [ -n "$incomplete" ] || { give_up "$doubt. 그래도 되돌려야 하면 restore.sh --incomplete로 — $hides"; return 1; }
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
  # 믿는 DB로 적지 않으면 앱이 켜지며 확인했던 사진을 모두 확인 전으로 돌리고 새 계보로 바꾼다. 바꾸기 전에 둘 다 적어
  # 그 사이 끊겨도 같은 명령을 다시 할 수 있게 한다
  if [ -n "$trust" ]; then
    { db_mark "$DB_FILE"; db_mark "$tmp"; } > "$trusted.new" && chown "$APP_UID:$APP_UID" "$trusted.new" && mv -f "$trusted.new" "$trusted" \
      || { give_up "믿는 DB를 적지 못했어요 ($trusted)"; return 1; }
  else log "확인했던 광장 사진은 모두 다시 확인해야 보여요 (plaza queue)"; fi
  rm -f "$DB_FILE-wal" "$DB_FILE-shm" # 옛 WAL이 새 DB에 섞이지 않게 먼저 지운다 (내용은 위 사본에 있다)
  mv -f "$tmp" "$DB_FILE" || { give_up "DB를 바꾸지 못했어요"; return 1; }
  [ -z "$trust" ] || db_mark "$DB_FILE" > "$trusted"
  mark_closed "$([ -n "$lacking" ] && echo incomplete || echo done)" "$why" "$lacking"
  log "DB ← $src"
  write_status
  app_compose start app
  healthy "$compose_file" "" || {
    log "복원했는데 앱이 안 떠요 — docker compose -p $COMPOSE_PROJECT logs app. 공개는 닫혀 있어요"; notify "복원 뒤 앱이 안 떠요"; return 1; }
  if [ -n "$lacking" ]; then
    log "앱은 안에서만 떴고 복원이 끝난 것은 아니에요: $lacking. 공개는 닫혀 있어요"; notify "모자란 채로 복원했어요 — 로그를 보세요"; return 4
  fi
  log "복원 끝 — 앱이 안에서만 떴어요. restore.sh --check로 확인하고 restore.sh --open으로 공개를 여세요"
  notify "복원 끝. 공개는 닫혀 있어요 — restore.sh --check 뒤 --open"
}

main "$@"
exit $?
