# shellcheck shell=bash
# 하루던전 운영 스크립트 공용 (docs/OPERATIONS.md) — 리눅스 서버(VPS)에서 root로, Docker compose 프로젝트 pob를 다룬다.
# 그 기계에만 맞는 값은 운영 폴더(POB_HOME)의 deploy.env에 두고, 비밀값은 app.env(권한 600)에만 둔다. 둘 다 커밋하지 않는다.
#
# 운영 폴더 (POB_HOME, 기본 /opt/pob):
#   deploy.env                 설정 (저장소 주소, 브랜치, 공개 주소, 보관 개수) — 비밀값 없음
#   app.env                    컨테이너 환경변수: JWT_SECRET·ADMIN_TOKEN·OpenAI 등 (600)
#   repo/                      GitHub 공개 저장소 체크아웃 (이미지 빌드 재료)
#   bin/                       이 스크립트들 (배포가 끝날 때 새 것으로 바꾼다 — 타이머는 여기를 부른다)
#   data/                      컨테이너 /data: 운영 DB(haru-dungeon.sqlite)와 광장 사진(plaza-photos-gated/) — uid 1000
#   backups/{daily,pre-deploy,pre-restore,photos}/
#   logs/                      deploy.log(한 줄 요약), deploy/<배포>.log, backup.log
#   state/                     status.json(전체), public/status.json(운영 주소 /deploy-status.json), compose.yaml(지금 것),
#                              closed(있으면 공개를 닫은 것 — 아래 close_public)
#   tunnel/                    config.yml + credentials.json (Cloudflare 터널, 커밋 금지). 공개를 닫은 동안은 config.yml.closed

set -o pipefail
umask 022

POB_HOME="${POB_HOME:-/opt/pob}"
if [ ! -f "$POB_HOME/deploy.env" ]; then
  echo "운영 설정이 없어요: $POB_HOME/deploy.env (scripts/deploy/install.sh 먼저)" >&2
  exit 2
fi
# shellcheck disable=SC1091
. "$POB_HOME/deploy.env"

: "${REPO_URL:=https://github.com/2square-korea-univ/pob.git}"
: "${BRANCH:=main}"
: "${APP_UID:=1000}"
: "${KEEP_IMAGES:=3}"
: "${KEEP_DAILY:=14}"
[[ "$KEEP_DAILY" =~ ^([2-9]|[1-9][0-9]+)$ ]] || { echo "KEEP_DAILY가 2 이상의 숫자가 아니에요 ($KEEP_DAILY) — 14일로 봐요" >&2; KEEP_DAILY=14; }
: "${KEEP_PRE_DEPLOY:=10}"
: "${HEALTH_TIMEOUT:=60}"
# 연습용 운영 폴더는 다른 이름을 준다 (docs/OPERATIONS.md "연습") — 도는 서비스와 섞이지 않게
: "${COMPOSE_PROJECT:=pob}"
: "${CLOUDFLARED_IMAGE:=cloudflare/cloudflared:2026.6.0}"
export POB_HOME CLOUDFLARED_IMAGE
# 실패하면 공개를 닫는 스크립트라는 표시. compose가 앱에 넘기고, 이것이 없으면 새 버전의 마이그레이션이 시작하지 않는다 (server/src/db/migrate.ts)
export POB_CAN_CLOSE=1

REPO="$POB_HOME/repo"
DATA_DIR="$POB_HOME/data"
DB_FILE="$DATA_DIR/haru-dungeon.sqlite"
PHOTO_DIR="$DATA_DIR/plaza-photos-gated"   # plaza-photos는 막아 둔 자리다 (server/src/plaza/photoGate.ts)
# 사진 확인이 든 버전을 아직 올리지 않은 서버면 사진은 막기 전의 자리에 있다 (docs/OPERATIONS.md "첫 전환")
[ -d "$PHOTO_DIR" ] || [ ! -d "$DATA_DIR/plaza-photos" ] || PHOTO_DIR="$DATA_DIR/plaza-photos"
STATE="$POB_HOME/state"
LIVE_COMPOSE="$STATE/compose.yaml"
CLOSED="$STATE/closed"
TUNNEL_CONFIG="$POB_HOME/tunnel/config.yml"
mkdir -p "$POB_HOME/logs/deploy" "$STATE/public" "$POB_HOME/backups/daily" "$POB_HOME/backups/pre-deploy" \
  "$POB_HOME/backups/pre-restore" "$POB_HOME/backups/photos" "$POB_HOME/backups/tmp"
chmod 700 "$POB_HOME/backups/daily" "$POB_HOME/backups/pre-deploy" "$POB_HOME/backups/pre-restore" "$POB_HOME/backups/photos"
chown "$APP_UID:$APP_UID" "$POB_HOME/backups/tmp" && chmod 700 "$POB_HOME/backups/tmp"

now() { date -u '+%Y-%m-%dT%H:%M:%SZ'; }
stamp() { date -u '+%Y%m%d-%H%M%S'; }
log() { printf '[%s] %s\n' "$(now)" "$*"; }

# 컨테이너의 node 사용자(uid 1000)로 — DB 옆에 root 소유 -wal·-shm 파일이 생기면 앱이 DB를 못 연다
# systemd 타이머에는 HOME이 없다 — sqlite3가 ~/.sqliterc를 찾다 매번 경고를 남기지 않게
as_app() { HOME=/tmp setpriv --reuid="$APP_UID" --regid="$APP_UID" --clear-groups "$@"; }

# 실패 알림: NOTIFY_CMD(글 한 줄을 인자로 받는 명령, 예: 메신저 웹훅 스크립트)가 있으면 부른다
notify() { [ -n "$NOTIFY_CMD" ] && "$NOTIFY_CMD" "하루던전 운영: $1" >/dev/null 2>&1; return 0; }

# docker compose. 첫 인자는 compose 파일, POB_TAG는 부르는 쪽이 넘긴다
compose() { local file="$1"; shift; docker compose -p "$COMPOSE_PROJECT" -f "$file" "$@"; }

live_commit() { cat "$STATE/live-commit" 2>/dev/null || true; }
live_tag() { cat "$STATE/live-tag" 2>/dev/null || true; }

# 지금 도는 버전을 적는다 (커밋, 태그). live 태그는 손으로 부르는 compose가 쓴다
set_live() {
  echo "$1" > "$STATE/live-commit"; echo "$2" > "$STATE/live-tag"; now > "$STATE/live-at"
  [ "$COMPOSE_PROJECT" != pob ] || docker tag "pob-app:$2" pob-app:live   # 연습이 진짜 live 태그를 옮기지 않게
}

# 마지막 배포 시도를 적는다: 커밋, 태그, 결과, 실패 단계(JSON 값), 로그 → status.json
record_attempt() {
  printf '{"at":"%s","commit":"%s","image":"pob-app:%s","result":"%s","failedStep":%s,"log":"%s"}\n' \
    "$(now)" "$1" "$2" "$3" "$4" "$5" > "$STATE/last-attempt.json"
  write_status
}

# DB 파일의 표 — 앱이 켤 때 견주는 값 (server/src/plaza/photoGate.ts markOf)
db_mark() { stat -c '%i-%W' "$1" 2>/dev/null || echo none; }

# ── 바깥 공개 ── 밖에서 앱에 닿는 길은 터널 하나다. 복원을 시작하거나 배포가 스스로 되돌리지 못하거나 운영자가 restore.sh --close를
# 부르면 닫고, 점검을 마친 운영자가 restore.sh --open으로만 다시 연다. 닫힌 동안 앱은 안에서만 닿는다(docker compose exec, status.sh).
# 터널을 멈추기만 하면 다시 켜는 길이 여럿이라(서버 재부팅, 타이머의 compose up, 손) 터널 설정도 옆으로 치운다 — 설정이 없으면
# cloudflared는 어느 터널인지 몰라 끝난다.
# state/closed는 한 줄씩: 단계(restoring·stopped·incomplete·done·failed·manual), 때, 까닭, 그때의 DB 표, 지금 놓인 DB에 모자란 것(없으면 빈 줄)
is_closed() { [ -e "$CLOSED" ]; }
closed_line() { sed -n "$1p" "$CLOSED" 2>/dev/null; }
# mark_closed <단계> <까닭> [모자란 것]. 셋째를 안 주면 앞의 것을 잇는다 — 모자란 채 복원한 뒤 다시 하다가 멈춰도 모자란 것은 남는다
mark_closed() {
  local gap; gap=$(closed_line 5)
  [ "$(closed_line 1)" != restoring ] || [ "$(closed_line 4)" = "$(db_mark "$DB_FILE")" ] || gap="복원이 DB를 바꾼 뒤 끊겼어요"
  printf '%s\n' "$1" "$(now)" "$2" "$(db_mark "$DB_FILE")" "${3-$gap}" > "$CLOSED.tmp" && sync "$CLOSED.tmp" && mv -f "$CLOSED.tmp" "$CLOSED"
}
# close_public <단계> <까닭> [함께 멈출 서비스]
close_public() { mark_closed "$1" "$2" && shut_tunnel "${@:3}"; }
# 터널(과 준 서비스)을 멈추고 설정을 치운다. 여러 번 불러도 같다. 멈춘 것을 확인하지 못하면 실패한다
shut_tunnel() {
  local tag; tag=$(live_tag)
  [ ! -f "$TUNNEL_CONFIG" ] || mv -f "$TUNNEL_CONFIG" "$TUNNEL_CONFIG.closed" || return 1
  [ -f "$LIVE_COMPOSE" ] || return 0
  POB_TAG="$tag" compose "$LIVE_COMPOSE" stop tunnel "$@" \
    && [ -z "$(POB_TAG="$tag" compose "$LIVE_COMPOSE" ps -q --status running tunnel "$@")" ]
}
# 닫혀 있고 DB 파일도 없으면 앱을 켜지 않는다 — 빈 DB로 시작해 버린다
lost_db() { is_closed && [ ! -f "$DB_FILE" ]; }

# 앱 컨테이너 안에서 주소 하나를 읽는다 (바깥에 연 포트가 없다)
app_get() {
  compose "$1" exec -T app node -e \
    "fetch('http://127.0.0.1:'+process.env.PORT+'$2').then(r=>r.ok?r.text():Promise.reject(r.status)).then(t=>process.stdout.write(t),()=>process.exit(1))" 2>/dev/null
}

# 상태 확인: /api/health가 답하고, 커밋을 주면 /version.json(서버가 켤 때 읽은 빌드)이 그 커밋이어야 한다
healthy() {
  local file="$1" want="$2" deadline=$(( $(date +%s) + HEALTH_TIMEOUT ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if app_get "$file" /api/health >/dev/null; then
      if [ -z "$want" ] || app_get "$file" /version.json | grep -q "\"$want\""; then return 0; fi
    fi
    sleep 2
  done
  return 1
}

# 파일 하나의 무결성 검사 (컨테이너 사용자로)
intact() { [ "$(as_app sqlite3 "$1" 'PRAGMA integrity_check;')" = "ok" ]; }

# 사본에서 지운 것의 표식을 뺀다 (server/src/db/goneMarks.ts) — 실으면 이 백업이 사는 만큼 더 남는다. 복원은 지금 DB의 표식을 쓴다.
# 계보와 몇 번째까지 지웠는지(sqlite_sequence)는 남는다 — 이 백업 뒤의 근거가 빠짐없는지 견줄 때 쓴다
forget_marks() {
  local has
  has=$(as_app sqlite3 "$1" "SELECT count(*) FROM sqlite_master WHERE name = 'gone_marks';") || return 1
  [ "$has" = 0 ] || as_app sqlite3 "$1" "DELETE FROM gone_marks WHERE kind <> 'origin';"
}

# 운영 DB 스냅샷 (온라인 백업 API — 앱이 도는 중에도 안전) → 한 파일로 접기 → 무결성 검사 → 표식 빼기 → 지운 줄의 옛 글자 빼기(VACUUM)
# → 다시 검사 → gzip. 만든 파일 경로를 찍는다. 앞의 검사를 빼면 안 된다 — VACUUM을 거치면 뒤의 검사에 안 보이는 깨짐이 있다.
# 어디서 실패하든 만들던 파일을 남기지 않는다
snapshot_db() {
  local kind="$1" label="$2" name tmp out
  [ -f "$DB_FILE" ] || { echo "운영 DB가 없어요: $DB_FILE" >&2; return 1; }
  name="haru-$(stamp)${label:+-$label}.sqlite"
  tmp="$POB_HOME/backups/tmp/$name"
  out="$POB_HOME/backups/$kind/$name.gz"
  if as_app sqlite3 "$DB_FILE" ".backup '$tmp'" && as_app sqlite3 "$tmp" 'PRAGMA journal_mode=DELETE;' >/dev/null \
    && intact "$tmp" && forget_marks "$tmp" && as_app sqlite3 "$tmp" 'VACUUM;' && intact "$tmp" \
    && ( umask 077; gzip -9 -c "$tmp" > "$out.partial" ) && mv "$out.partial" "$out"; then
    rm -f "$tmp"*
    echo "$out"
  else
    rm -f "$tmp"* "$out.partial"
    echo "백업을 뜨지 못했어요 (깨졌거나 자리가 없음)" >&2
    return 1
  fi
}

# 떠 둔 DB(.sqlite.gz)와 사진 폴더가 한 쌍인지 본다: 사진 줄마다 같은 크기의 보통 파일이 있어야 한다. 하나라도 모자라면 아니다
#   photo_snapshot verify <DB> <폴더>
#   photo_snapshot latest               지금도 맞는 마지막 매일 백업의 쌍 "<DB의 때> <사진의 때>". 표식(last-photo-pair, last-backup.json)이
#                                       가리키는 것부터 보고, 표식이 없거나 틀리면 남은 것에서 찾는다. 없으면 아무것도 찍지 않는다
#   photo_snapshot partial <DB>         맞는 쌍이 없을 때 치우기가 남길 사진 폴더. 손으로 일부라도 되살릴 자료일 뿐, 정상 백업이라는 뜻이 아니다
photo_snapshot() {
  python3 - "$POB_HOME" "$@" <<'PY'
import gzip, json, re, shutil, sqlite3, sys, tempfile, zlib
from contextlib import closing
from pathlib import Path

home = Path(sys.argv[1])
backups, state = home / 'backups', home / 'state'

def matches(db, folder, recorded=False):
    try:
        with gzip.open(db) as source, tempfile.NamedTemporaryFile(dir=backups / 'tmp') as copy:
            shutil.copyfileobj(source, copy)
            copy.flush()
            if not copy.tell():
                return False
            with closing(sqlite3.connect(copy.name)) as conn:
                if conn.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                    return False
                if not conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='plaza_photos'").fetchone():
                    return recorded or any(p.is_file() for p in folder.iterdir())
                for key, mime, size in conn.execute('SELECT id, mime, bytes FROM plaza_photos'):
                    if not isinstance(key, str) or mime not in ('image/png', 'image/jpeg'):
                        return False
                    file = folder / (key + ('.png' if mime == 'image/png' else '.jpg'))
                    if file.parent != folder or file.is_symlink() or not file.is_file() or file.stat().st_size != size:
                        return False
                return True
    except (FileNotFoundError, gzip.BadGzipFile, EOFError, zlib.error, sqlite3.DatabaseError):
        return False

if sys.argv[2] == 'verify':
    sys.exit(0 if matches(Path(sys.argv[3]), Path(sys.argv[4]), recorded=True) else 1)

daily, photos = backups / 'daily', backups / 'photos'
stamp = r'[0-9]{8}-[0-9]{6}'
dbs = {p.name[5:20]: p for p in daily.iterdir()
       if re.fullmatch('haru-' + stamp + r'\.sqlite\.gz', p.name) and p.is_file() and not p.is_symlink()}
dirs = {p.name: p for p in photos.iterdir()
        if re.fullmatch(stamp, p.name) and p.is_dir() and not p.is_symlink()}

if sys.argv[2] == 'partial':
    files = {name: {(p.name, p.stat().st_size) for p in dirs[name].iterdir() if not p.is_symlink() and p.is_file() and p.stat().st_size}
             for name in sorted(dirs, reverse=True)}
    pictured = [name for name in files if any(file.endswith(('.png', '.jpg')) for file, _ in files[name])]
    others = [name for name in files if files[name]] or list(files)
    try:
        with gzip.open(sys.argv[3]) as source, tempfile.NamedTemporaryFile(dir=backups / 'tmp') as copy:
            shutil.copyfileobj(source, copy)
            copy.flush()
            with closing(sqlite3.connect(copy.name)) as conn:
                if conn.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                    raise sqlite3.DatabaseError
                ends = {'image/png': '.png', 'image/jpeg': '.jpg'}
                wanted = {(f'{key}{ends[mime]}', size) for key, mime, size in conn.execute('SELECT id, mime, bytes FROM plaza_photos') if mime in ends}
    except (OSError, EOFError, zlib.error, sqlite3.Error):
        print(*(pictured or others[:1])) # 어느 사진이 쓸 것인지 모른다 — 사진이 든 폴더를 모두 남긴다
    else:
        print(*([name for name in files if files[name] & wanted] or pictured or others)[:1])
    sys.exit(0)

def emit(db, folder):
    print(db, folder)
    sys.exit(0)

def recorded_pair(path):
    try:
        record = json.loads(path.read_text())
        if path.name == 'status.json':
            record = record['lastBackup']
        db, folder = Path(record['db']), Path(record['photos'])
        key = db.name[5:20]
        if dbs.get(key) == db and dirs.get(folder.name) == folder and key <= folder.name:
            return key, folder.name
    except (OSError, KeyError, TypeError, ValueError):
        pass

try:
    key = (backups / 'last-photo-pair').read_text().strip()
    marker = (key, key) if key in dbs and key in dirs else None
except (OSError, ValueError):
    marker = None

records = {marker, recorded_pair(state / 'last-backup.json'), recorded_pair(state / 'status.json')}
records.discard(None)
for db, folder in sorted(records, reverse=True):
    if matches(dbs[db], dirs[folder], recorded=True):
        emit(db, folder)

next_db = None
for db in sorted(dbs, reverse=True):
    for folder in sorted(f for f in dirs if db <= f and (not next_db or f < next_db)):
        if (db, folder) not in records and matches(dbs[db], dirs[folder]):
            emit(db, folder)
    next_db = db
PY
}

# 보관 기간(KEEP_DAILY일)이 찬 백업을 지운다. 배포 타이머(몇 분마다)와 매일 백업이 부른다.
# 나이는 이름의 때로 잰다 — 사진 폴더와 broken-*의 mtime은 원본 파일의 것이다. 이름에 때가 없는 파일(손으로 뜬 것)만 mtime으로. 기간보다 한 시간 일찍 지워 다음 확인까지 넘기지 않는다.
# 배포 타이머를 멈춰 두면 매일 백업 때(install.sh의 04:10 KST = 전날 19:10 UTC)만 치운다. 그동안은 매일 백업의 DB와 사진 가운데 그다음 04:10
# 전에 KEEP_DAILY일이 차는 것을 이번에 지운다 — 딱 그때 차는 것은 그때 지운다. 배포·복원 직전 백업은 하루 더 일찍 지운다.
# 나이와 상관없이 남기는 것: 가장 새 DB 백업 하나, 그리고 마지막으로 검증된 매일 백업의 DB와 사진 한 쌍. 백업이 내리 실패하는 동안 더 새 배포 전
# DB가 있어도 쌍의 한쪽만 지우지 않게. 맞는 쌍이 하나도 없으면 가장 새 DB의 사진이 한 장이라도 온전히 든 가장 새 사진 폴더를 남긴다. 그 DB를 읽지
# 못하면 사진이 든 폴더를 모두 남기고 0으로 끝낸다 — 실패로 끝내면 매일 백업까지 막혀 새 쌍이 생기지 않는다.
# 매일 백업이 사본을 놓는 동안에는 기다린다(backup.lock)
drop_old_backups() (
  flock -w 60 8 || return 1
  local b="$POB_HOME/backups" minutes=$(( KEEP_DAILY * 1440 - 60 )) cut cut_pre newest_db pair db_at photo_at path at limit checked=""
  local now next cut_next="" daily_at=$(( 19 * 3600 + 10 * 60 ))
  cut=$(date -u -d "-$minutes minutes" '+%Y%m%d-%H%M%S') || return 1
  cut_pre="$cut"
  if ! systemctl is-active --quiet pob-deploy.timer; then
    cut_pre=$(date -u -d "-$(( minutes - 1440 )) minutes" '+%Y%m%d-%H%M%S') || return 1
    now=$(date -u +%s) || return 1
    next=$(( now - (now - daily_at) % 86400 + 86400 ))
    cut_next=$(date -u -d "@$(( next - KEEP_DAILY * 86400 ))" '+%Y%m%d-%H%M%S') || return 1
  fi
  newest_db=$(find "$b/daily" "$b/pre-deploy" -name 'haru-[0-9]*.sqlite.gz' -printf '%f %p\n' | sort | tail -n 1 | cut -d' ' -f2-)
  find "$b/daily" "$b/photos" "$b/pre-deploy" "$b/pre-restore" -mindepth 1 -maxdepth 1 | while read -r path; do
    at="${path##*/}"; at="${at#haru-}"; at="${at#broken-}"; at="${at:0:15}"
    [[ "$at" =~ ^[0-9]{8}-[0-9]{6}$ ]] || { [ -f "$path" ] && at=$(date -u -r "$path" '+%Y%m%d-%H%M%S'); } || continue
    limit="$cut"
    if [[ "$path" == "$b"/pre-* ]]; then limit="$cut_pre"
    elif [[ "$cut_next" > "$cut" && ( ( "$path" == "$b/daily/haru-$at.sqlite.gz" && -f "$path" ) || ( "$path" == "$b/photos/$at" && -d "$path" ) ) ]]; then
      limit="$cut_next"
    fi
    [[ "$at" < "$limit" && "$path" != "$newest_db" ]] || continue
    if [[ -z "$checked" && ( "$path" == "$b"/daily/* || "$path" == "$b"/photos/* ) ]]; then
      pair=$(photo_snapshot latest) || return 1 # 고르지 못하면 아무것도 지우지 않는다
      read -r db_at photo_at <<< "$pair"
      [ -n "$pair" ] || photo_at=$(photo_snapshot partial "$newest_db") || return 1
      checked=1
    fi
    [[ "$path" != "$b/daily/haru-$db_at.sqlite.gz" && " $photo_at " != *" ${path#"$b/photos/"} "* ]] || continue
    rm -rf "$path" || return 1
  done || return 1
  # 도중에 죽어 남은 것 (떠 둔 사본에는 원문이 그대로 있다). 폴더째 본다 — 매일 백업이 모으는 사진의 mtime은 원본 것이라 오래됐다
  find "$b/tmp" -mindepth 1 -maxdepth 1 -mmin +60 -exec rm -rf {} +
  find "$b" -mindepth 2 -maxdepth 2 -name '*.partial' -mmin +60 -delete
) 8>"$STATE/backup.lock"

# 도는 앱의 로그를 떠 둔다 — 컨테이너를 바꾸면 사라진다. 최근 10개만
save_app_log() {
  local out="$POB_HOME/logs/app-$(stamp).log"
  ( umask 077; compose "$LIVE_COMPOSE" logs --no-color --no-log-prefix app > "$out" 2>&1 ) && log "앱 로그 → $out"
  prune "$POB_HOME/logs" 10 'app-*.log'
}

# 폴더 안 항목을 이름순(=때순)으로 두고 오래된 것부터 지워 keep개만 남긴다
prune() {
  local dir="$1" keep="$2" pattern="$3" count
  count=$(find "$dir" -mindepth 1 -maxdepth 1 -name "$pattern" | wc -l)
  [ "$count" -gt "$keep" ] || return 0
  find "$dir" -mindepth 1 -maxdepth 1 -name "$pattern" | sort | head -n $(( count - keep )) | while read -r old; do rm -rf "$old"; done
}

# status.json(전체)과 public/status.json(운영 주소 /deploy-status.json — 경로·비밀값 없이)을 state/의 작은 파일들로 다시 쓴다
write_status() {
  python3 - "$STATE" <<'PY'
import json, os, sys
st = sys.argv[1]
def read(name):
    try:
        with open(os.path.join(st, name)) as f:
            return f.read().strip() or None
    except FileNotFoundError:
        return None
def read_json(name):
    text = read(name)
    return json.loads(text) if text else None
attempt = read_json('last-attempt.json')
backup = read_json('last-backup.json')
closed = read('closed')
full = {
    'closed': closed and dict(zip(('phase', 'at', 'why'), closed.split('\n'))),
    'live': {'commit': read('live-commit'), 'image': read('live-tag'), 'since': read('live-at')},
    'lastAttempt': attempt,
    'lastBackup': backup,
    'skippedFailedCommit': read('failed-commit'),
    'lastCheck': {'at': read('last-check'), 'error': read('last-check-error')},
}
public = {
    'live': {'commit': full['live']['commit'], 'since': full['live']['since']},
    'lastAttempt': attempt and {k: attempt.get(k) for k in ('at', 'commit', 'result', 'failedStep')},
    'lastBackup': backup and {'at': backup.get('at')},
    'lastCheck': {'at': full['lastCheck']['at'], 'ok': full['lastCheck']['error'] is None},
}
for path, data in ((os.path.join(st, 'status.json'), full), (os.path.join(st, 'public', 'status.json'), public)):
    with open(path + '.tmp', 'w') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(path + '.tmp', path)
    os.chmod(path, 0o644)
PY
}
