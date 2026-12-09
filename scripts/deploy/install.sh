#!/bin/bash
# 하루던전 운영 설치 (docs/OPERATIONS.md) — 한 번 돌리면 된다. 다시 돌려도 같은 상태가 된다(설정·비밀값은 있으면 두고, launchd 작업만 다시 올린다).
#
#   HARU_HOME=~/services/haru-dungeon PUBLIC_URL=https://… scripts/deploy/install.sh [--translation-from <개발 server/.env>]
#
# 하는 일:
#   1. 운영 폴더와 deploy.env(이 맥 설정: node 경로·포트·라벨)를 만든다
#   2. shared/server.env(운영 비밀값)를 처음 한 번 만든다 — JWT_SECRET·ADMIN_TOKEN은 새로 뽑고, 값은 찍지 않는다.
#      --translation-from을 주면 그 파일의 번역 설정 줄(LLM_PROVIDER·OPENAI_*·STAT_DECIDER)만 옮긴다
#   3. 서버 작업을 올리고 첫 배포(지금 main)를 돌린다
#   4. launchd 작업: 서버(늘), 배포 확인(DEPLOY_INTERVAL초마다), 매일 백업(04:10), 잠들지 않기, 터널(tunnel/config.yml이 있으면)

set -e
HARU_HOME="${HARU_HOME:-$HOME/services/haru-dungeon}"
HERE="$(cd "$(dirname "$0")" && pwd)"
TRANSLATION_FROM=""
[ "$1" = "--translation-from" ] && TRANSLATION_FROM="$2"

mkdir -p "$HARU_HOME/shared/data" "$HARU_HOME/logs" "$HARU_HOME/state" "$HARU_HOME/tunnel"
chmod 700 "$HARU_HOME" "$HARU_HOME/shared"

if [ ! -f "$HARU_HOME/deploy.env" ]; then
  node_dir="$(dirname "$(node -p 'process.execPath')")"
  cat > "$HARU_HOME/deploy.env" <<CONF
# 하루던전 운영 — 이 맥 설정 (비밀값 없음). scripts/deploy/lib.sh가 읽는다
REPO_URL=https://github.com/2square-korea-univ/pob.git
BRANCH=main
# node 버전을 바꾸면 better-sqlite3를 다시 빌드해야 한다 — 바꾼 뒤 deploy.sh --force
NODE_BIN_DIR=$node_dir
PORT=${PORT:-18790}
PUBLIC_URL=${PUBLIC_URL:-}
LABEL=com.haru-dungeon
DEPLOY_INTERVAL=180
KEEP_RELEASES=3
KEEP_DAILY=14
KEEP_PRE_DEPLOY=10
NOTIFY=1
CONF
  echo "만듦: $HARU_HOME/deploy.env"
fi
# shellcheck disable=SC1091
. "$HARU_HOME/deploy.env"

ENV_FILE="$HARU_HOME/shared/server.env"
if [ ! -f "$ENV_FILE" ]; then
  umask 077
  cat > "$ENV_FILE" <<CONF
# 하루던전 운영 서버 설정 — 비밀값이 들어 있다. 권한 600, 커밋·출력 금지. 바꾸면 서버 재시작:
#   launchctl kickstart -k gui/\$(id -u)/$LABEL.server
NODE_ENV=production
HOST=127.0.0.1
PORT=$PORT
# 웹 빌드는 각 배포의 dist (서버 작업 폴더 server/ 기준)
WEB_DIR=../dist
DATABASE_URL=file:$HARU_HOME/shared/data/haru-dungeon.sqlite
PLAZA_PHOTO_DIR=$HARU_HOME/shared/data/plaza-photos
# 터널·serve만 닿는다(HOST=127.0.0.1) — 그들이 붙인 실제 IP로 레이트 리밋
TRUST_PROXY=true
CORS_ORIGIN=${PUBLIC_URL:-http://127.0.0.1:$PORT}
JWT_SECRET=$(openssl rand -hex 32)
ADMIN_TOKEN=$(openssl rand -hex 32)
RUN_LIVE_LLM_TESTS=false

# ── 번역·능력치 — 여기만 바꾸면 된다 (docs/OPERATIONS.md "번역 바꾸기") ──
#   OpenAI:   LLM_PROVIDER=openai + OPENAI_API_KEY (STAT_DECIDER 비우면 OpenAI 결정기)
#   과금 없음: LLM_PROVIDER=library, STAT_DECIDER=keyword, OPENAI_API_KEY 줄 지우기
CONF
  if [ -n "$TRANSLATION_FROM" ]; then
    grep -E '^(LLM_PROVIDER|OPENAI_[A-Z_]+|STAT_DECIDER|TRANSLATION_LIBRARY_DIR)=' "$TRANSLATION_FROM" >> "$ENV_FILE" || true
    echo "번역 설정 옮김: $(grep -E '^(LLM_PROVIDER|OPENAI_[A-Z_]+|STAT_DECIDER)=' "$ENV_FILE" | cut -d= -f1 | tr '\n' ' ')"
  else
    printf 'LLM_PROVIDER=library\nSTAT_DECIDER=keyword\n' >> "$ENV_FILE"
  fi
  chmod 600 "$ENV_FILE"
  echo "만듦: $ENV_FILE (JWT_SECRET·ADMIN_TOKEN 새로 뽑음)"
fi

AGENTS="$HOME/Library/LaunchAgents"
uid="$(id -u)"
plist() { # 라벨 끝, 내용(dict 안) → 파일을 쓰고 다시 올린다
  local name="$1" body="$2" file="$AGENTS/$LABEL.$1.plist"
  cat > "$file" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL.$name</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HARU_HOME</key><string>$HARU_HOME</string>
    <key>PATH</key><string>$NODE_BIN_DIR:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
$body
</dict>
</plist>
PLIST
  plutil -lint -s "$file"
  launchctl bootout "gui/$uid/$LABEL.$name" 2>/dev/null || true
  launchctl bootstrap "gui/$uid" "$file"
  echo "올림: $LABEL.$name"
}

server_body="  <key>ProgramArguments</key><array><string>$NODE_BIN_DIR/node</string><string>dist/index.js</string></array>
  <key>WorkingDirectory</key><string>$HARU_HOME/current/server</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardOutPath</key><string>$HARU_HOME/logs/server.log</string>
  <key>StandardErrorPath</key><string>$HARU_HOME/logs/server.log</string>"

# 서버 작업을 먼저 올린다 — 첫 배포 전에는 current가 없어 못 뜨고 기다리다가, 배포의 바꾸기 단계(kickstart)에서 뜬다
plist server "$server_body"
if [ ! -L "$HARU_HOME/current" ]; then
  echo "첫 배포 ($BRANCH)… 로그: $HARU_HOME/logs/deploy.log"
  HARU_HOME="$HARU_HOME" "$HERE/deploy.sh" --force || true
fi

plist deploy "  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$HARU_HOME/current/scripts/deploy/deploy.sh</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>${DEPLOY_INTERVAL:-180}</integer>
  <key>Nice</key><integer>5</integer>
  <key>StandardOutPath</key><string>$HARU_HOME/logs/deploy.out.log</string>
  <key>StandardErrorPath</key><string>$HARU_HOME/logs/deploy.out.log</string>"

plist backup "  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$HARU_HOME/current/scripts/deploy/backup.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>4</integer><key>Minute</key><integer>10</integer></dict>
  <key>StandardOutPath</key><string>$HARU_HOME/logs/backup.log</string>
  <key>StandardErrorPath</key><string>$HARU_HOME/logs/backup.log</string>"

# 맥이 쉬면(잠자기) 서버도 멈춘다 — 전원에 꽂혀 있는 동안 잠들지 않게
plist awake "  <key>ProgramArguments</key><array><string>/usr/bin/caffeinate</string><string>-ims</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>"

if [ -f "$HARU_HOME/tunnel/config.yml" ]; then
  plist tunnel "  <key>ProgramArguments</key><array><string>$(command -v cloudflared)</string><string>tunnel</string><string>--no-autoupdate</string><string>--config</string><string>$HARU_HOME/tunnel/config.yml</string><string>run</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$HARU_HOME/logs/tunnel.log</string>
  <key>StandardErrorPath</key><string>$HARU_HOME/logs/tunnel.log</string>"
fi

"$HERE/status.sh"
