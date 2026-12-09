# shellcheck shell=bash
# 하루던전 운영 스크립트 공용 (docs/OPERATIONS.md). deploy.sh·backup.sh·restore.sh·status.sh·install.sh가 불러 쓴다.
# 이 맥에만 맞는 값은 운영 폴더의 deploy.env에 둔다 — 저장소에는 넣지 않는다.
#
# 운영 폴더 (HARU_HOME):
#   deploy.env              이 맥 설정 (포트, node 경로, 라벨, 보관 개수)
#   repo.git/               GitHub에서 받는 bare 저장소
#   releases/<때>-<커밋>/   배포 하나 (소스 + node_modules + server/dist + dist(웹))
#   current -> releases/…   지금 도는 배포 (launchd 서버가 이 아래 server/에서 뜬다)
#   shared/server.env       운영 비밀값·설정 (권한 600). 각 배포의 server/.env가 이것을 가리킨다
#   shared/data/            운영 DB(haru-dungeon.sqlite)와 광장 사진(plaza-photos/)
#   backups/{daily,pre-deploy,pre-restore,photos}/
#   logs/                   server.log, deploy.log, backup.log, deploy/<배포>.log
#   state/                  status.json과 그 재료, 잠금

set -o pipefail

HARU_HOME="${HARU_HOME:-$HOME/services/haru-dungeon}"
if [ ! -f "$HARU_HOME/deploy.env" ]; then
  echo "운영 설정이 없어요: $HARU_HOME/deploy.env (scripts/deploy/install.sh 먼저)" >&2
  exit 2
fi
# shellcheck disable=SC1091
. "$HARU_HOME/deploy.env"

: "${REPO_URL:=https://github.com/2square-korea-univ/pob.git}"
: "${BRANCH:=main}"
: "${PORT:=18790}"
: "${LABEL:=com.haru-dungeon}"
: "${KEEP_RELEASES:=3}"
: "${KEEP_DAILY:=14}"
: "${KEEP_PRE_DEPLOY:=10}"
: "${HEALTH_TIMEOUT:=40}"
: "${NOTIFY:=1}"
: "${NODE_BIN_DIR:?deploy.env에 NODE_BIN_DIR(node가 있는 폴더)를 넣어 주세요}"

export PATH="$NODE_BIN_DIR:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export EXPO_NO_TELEMETRY=1 CI=1 NPM_CONFIG_AUDIT=false NPM_CONFIG_FUND=false NPM_CONFIG_UPDATE_NOTIFIER=false
mkdir -p "$HARU_HOME/tmp" "$HARU_HOME/logs/deploy" "$HARU_HOME/state" "$HARU_HOME/releases" \
  "$HARU_HOME/backups/daily" "$HARU_HOME/backups/pre-deploy" "$HARU_HOME/backups/pre-restore" "$HARU_HOME/backups/photos"

DATA_DIR="$HARU_HOME/shared/data"
DB_FILE="$DATA_DIR/haru-dungeon.sqlite"
PHOTO_DIR="$DATA_DIR/plaza-photos"
STATE="$HARU_HOME/state"
SERVER_PLIST="$HOME/Library/LaunchAgents/$LABEL.server.plist"
LOCAL_URL="http://127.0.0.1:$PORT"

now() { date '+%Y-%m-%dT%H:%M:%S%z'; }
stamp() { date '+%Y%m%d-%H%M%S'; }
log() { printf '[%s] %s\n' "$(now)" "$*"; }

notify() {
  [ "$NOTIFY" = "1" ] || return 0
  /usr/bin/osascript -e "display notification \"$1\" with title \"하루던전 운영\"" >/dev/null 2>&1 || true
}

live_commit() { cat "$HARU_HOME/current/REVISION" 2>/dev/null || true; }

# status.json — 지금 도는 커밋, 마지막 배포 시도, 마지막 백업, 마지막 확인 (state/의 작은 파일들로 다시 쓴다)
write_status() {
  local live_release=""
  [ -L "$HARU_HOME/current" ] && live_release="$(basename "$(readlink "$HARU_HOME/current")")"
  jq -n \
    --arg live "$(live_commit)" \
    --arg release "$live_release" \
    --arg liveAt "$(cat "$STATE/live-at" 2>/dev/null)" \
    --argjson attempt "$(cat "$STATE/last-attempt.json" 2>/dev/null || echo null)" \
    --argjson backup "$(cat "$STATE/last-backup.json" 2>/dev/null || echo null)" \
    --arg failed "$(cat "$STATE/failed-commit" 2>/dev/null)" \
    --arg checkedAt "$(cat "$STATE/last-check" 2>/dev/null)" \
    --arg checkError "$(cat "$STATE/last-check-error" 2>/dev/null)" \
    '{live: {commit: $live, release: $release, since: $liveAt}, lastAttempt: $attempt, lastBackup: $backup,
      skippedFailedCommit: (if $failed == "" then null else $failed end),
      lastCheck: {at: $checkedAt, error: (if $checkError == "" then null else $checkError end)}}' \
    > "$STATE/status.json.tmp" && mv "$STATE/status.json.tmp" "$STATE/status.json"
}

# 지금 도는 서버가 건강한가. 커밋을 주면 그 커밋의 빌드로 떠 있어야 통과 (/version.json은 서버가 켤 때 읽은 값)
healthy() {
  local want="$1" deadline=$(( $(date +%s) + HEALTH_TIMEOUT ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if curl -fsS -m 5 "$LOCAL_URL/api/health" >/dev/null 2>&1; then
      if [ -z "$want" ] || curl -fsS -m 5 "$LOCAL_URL/version.json" 2>/dev/null | grep -q "\"$want\""; then
        return 0
      fi
    fi
    sleep 2
  done
  return 1
}

restart_server() { launchctl kickstart -k "gui/$(id -u)/$LABEL.server"; }
# 내리기는 비동기다 — 다 내려갈 때까지 기다려야 바로 다시 올릴 수 있다
stop_server() {
  local i=0
  launchctl bootout "gui/$(id -u)/$LABEL.server" 2>/dev/null || true
  while launchctl print "gui/$(id -u)/$LABEL.server" >/dev/null 2>&1 && [ $i -lt 30 ]; do sleep 1; i=$((i + 1)); done
}
start_server() {
  local i=0
  until launchctl bootstrap "gui/$(id -u)" "$SERVER_PLIST" 2>/dev/null; do
    i=$((i + 1)); [ $i -ge 10 ] && { echo "서버 작업을 올리지 못했어요 ($SERVER_PLIST)" >&2; return 1; }
    sleep 1
  done
}

# 운영 DB 스냅샷 하나 (온라인 백업 API라 서버가 도는 중에도 안전) → 무결성 확인 → gzip. 만든 파일 경로를 찍는다
snapshot_db() {
  local kind="$1" label="$2" out tmp
  [ -f "$DB_FILE" ] || { echo "운영 DB가 없어요: $DB_FILE" >&2; return 1; }
  out="$HARU_HOME/backups/$kind/haru-$(stamp)${label:+-$label}.sqlite"
  tmp="$out.partial"
  sqlite3 "$DB_FILE" ".backup '$tmp'" || { rm -f "$tmp"; return 1; }
  # 사본은 원본처럼 WAL 모드다 — 한 파일로 접어(-wal·-shm 없이) 두고 나서 검사한다
  sqlite3 "$tmp" 'PRAGMA journal_mode=DELETE;' >/dev/null || { rm -f "$tmp"*; return 1; }
  if [ "$(sqlite3 "$tmp" 'PRAGMA integrity_check;')" != "ok" ]; then
    rm -f "$tmp"*; echo "백업 무결성 검사 실패" >&2; return 1
  fi
  rm -f "$tmp-wal" "$tmp-shm"
  mv "$tmp" "$out" && gzip -9 "$out" && echo "$out.gz"
}

# 폴더 안의 항목을 이름순(=때순)으로 두고 오래된 것부터 keep개만 남긴다
prune() {
  local dir="$1" keep="$2" pattern="$3" count
  count=$(find "$dir" -mindepth 1 -maxdepth 1 -name "$pattern" | wc -l | tr -d ' ')
  [ "$count" -gt "$keep" ] || return 0
  find "$dir" -mindepth 1 -maxdepth 1 -name "$pattern" | sort | head -n $(( count - keep )) | while read -r old; do
    rm -rf "$old"
  done
}
