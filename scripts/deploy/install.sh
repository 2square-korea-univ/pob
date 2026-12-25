#!/bin/bash
# 하루던전 운영 설치 (docs/OPERATIONS.md) — 리눅스 서버에서 root로 한 번 돌린다. 다시 돌려도 같은 상태가 된다
# (설정·비밀값은 있으면 두고, 스크립트와 systemd 타이머만 다시 쓴다).
#
#   POB_HOME=/opt/pob PUBLIC_URL=https://<공개 주소> scripts/deploy/install.sh [--translation-from <번역 설정 줄 파일>]
#   (FIRST_REF=<ref>를 주면 첫 배포만 main 대신 그 ref — 머지 전 시험용)
#
# 하는 일:
#   1. 운영 폴더와 deploy.env(설정, 비밀값 없음)를 만든다
#   2. app.env(컨테이너 비밀값, 600)를 처음 한 번 만든다 — JWT_SECRET·ADMIN_TOKEN은 이 기계에서 새로 뽑고 값은 찍지 않는다.
#      --translation-from을 주면 그 파일의 번역 설정 줄(LLM_PROVIDER·OPENAI_*·STAT_DECIDER)만 옮기고, 없으면 과금 없는 번역 묶음
#   3. 저장소를 받고, 첫 배포(지금 main)를 한다 — tunnel/config.yml·credentials.json이 먼저 있어야 터널이 뜬다
#   4. systemd 타이머: pob-deploy.timer(DEPLOY_INTERVAL초마다 배포 확인), pob-backup.timer(매일 04:10 KST)
# 컨테이너는 restart: unless-stopped라 서버를 다시 켜면 Docker가 다시 띄운다.

set -e
[ "$(id -u)" = 0 ] || { echo "root로 돌려 주세요" >&2; exit 2; }
POB_HOME="${POB_HOME:-/opt/pob}"
HERE="$(cd "$(dirname "$0")" && pwd)"
TRANSLATION_FROM=""
[ "$1" = "--translation-from" ] && TRANSLATION_FROM="$2"
for tool in docker git sqlite3 rsync python3 openssl setpriv flock curl; do
  command -v "$tool" >/dev/null || { echo "$tool이 필요해요" >&2; exit 2; }
done

mkdir -p "$POB_HOME"/{bin,data,state/public,logs,backups,tunnel}
# 711: 다른 사용자는 들여다보지 못하고 지나가기만 — 백업·마이그레이션 확인이 컨테이너 사용자(uid 1000)로 data/와
# backups/tmp/에 닿아야 한다 (DB 옆 -wal·-shm이 root 것이 되면 앱이 DB를 못 연다). 비밀값(app.env 600)·백업 파일(600)·
# 백업 폴더(700)·터널 폴더(700)는 따로 막혀 있다
chmod 711 "$POB_HOME" "$POB_HOME/backups"
chown 1000:1000 "$POB_HOME/data" && chmod 700 "$POB_HOME/data"

if [ ! -f "$POB_HOME/deploy.env" ]; then
  cat > "$POB_HOME/deploy.env" <<CONF
# 하루던전 운영 설정 (비밀값 없음) — scripts/deploy/lib.sh가 읽는다
REPO_URL=https://github.com/2square-korea-univ/pob.git
BRANCH=main
PUBLIC_URL=${PUBLIC_URL:-}
# 컨테이너 node 사용자 (DB·사진 파일 주인)
APP_UID=1000
CLOUDFLARED_IMAGE=cloudflare/cloudflared:2026.6.0
DEPLOY_INTERVAL=180
KEEP_IMAGES=3
KEEP_DAILY=14
KEEP_PRE_DEPLOY=10
# 실패 알림: 글 한 줄을 인자로 받는 명령 (비우면 알림 없음, status.json·/deploy-status.json으로 본다)
NOTIFY_CMD=
CONF
  echo "만듦: $POB_HOME/deploy.env"
fi
# shellcheck disable=SC1091
. "$POB_HOME/deploy.env"
# 손으로 부르는 `docker compose -p pob -f $POB_HOME/state/compose.yaml …`도 같은 값을 쓰게 — compose는 그 파일 폴더의 .env를 읽는다
# (이미지 태그 POB_TAG는 비우면 live = 지금 도는 이미지). deploy.env를 고치면 설치를 다시 돌려 맞춘다
printf 'POB_HOME=%s\nCLOUDFLARED_IMAGE=%s\n' "$POB_HOME" "${CLOUDFLARED_IMAGE:-cloudflare/cloudflared:2026.6.0}" > "$POB_HOME/state/.env"

ENV_FILE="$POB_HOME/app.env"
if [ ! -f "$ENV_FILE" ]; then
  ( umask 077
    cat > "$ENV_FILE" <<CONF
# 하루던전 운영 컨테이너 환경변수 — 비밀값이 들어 있다. 권한 600, 커밋·출력 금지.
# 바꾸면: docker compose -p pob -f $POB_HOME/state/compose.yaml up -d --force-recreate app
# (DATABASE_URL·PORT·HOST·WEB_DIR은 이미지가 정한다 — 여기 넣지 않는다)
NODE_ENV=production
CORS_ORIGIN=${PUBLIC_URL:-http://localhost}
# 터널(cloudflared)만 닿는다 — 그가 붙인 실제 IP(cf-connecting-ip)로 레이트 리밋
TRUST_PROXY=true
JWT_SECRET=$(openssl rand -hex 32)
ADMIN_TOKEN=$(openssl rand -hex 32)
RUN_LIVE_LLM_TESTS=false

# ── 하루 상한 (docs/OPERATIONS.md "비용 상한") — 주석을 풀어 바꾼다. 없으면 기본값 ──
#OPENAI_DAILY_RECORDS_PER_USER=30
#OPENAI_DAILY_BUDGET_USD=5
#PLAZA_PHOTO_DAILY_MB=30

# ── 번역·능력치 — 여기만 바꾸면 된다 (docs/OPERATIONS.md "번역 바꾸기") ──
#   OpenAI:   LLM_PROVIDER=openai + OPENAI_API_KEY (STAT_DECIDER 비우면 OpenAI 결정기)
#   과금 없음: LLM_PROVIDER=library, STAT_DECIDER=keyword, OPENAI_API_KEY 줄 지우기
CONF
    if [ -n "$TRANSLATION_FROM" ]; then
      grep -E '^(LLM_PROVIDER|OPENAI_[A-Z_]+|STAT_DECIDER)=' "$TRANSLATION_FROM" >> "$ENV_FILE" || true
    else
      printf 'LLM_PROVIDER=library\nSTAT_DECIDER=keyword\n' >> "$ENV_FILE"
    fi )
  echo "만듦: $ENV_FILE (JWT_SECRET·ADMIN_TOKEN 새로 뽑음, 번역: $(grep -E '^(LLM_PROVIDER|OPENAI_[A-Z_]+|STAT_DECIDER)=' "$ENV_FILE" | cut -d= -f1 | tr '\n' ' '))"
fi

[ -d "$POB_HOME/repo/.git" ] || git clone --quiet "$REPO_URL" "$POB_HOME/repo"
install -m 755 "$HERE"/*.sh "$POB_HOME/bin/"

# 터널 파일: cloudflared 컨테이너(uid 65532)가 읽는다 — 폴더째 그 사용자 것 (폴더가 root 700이면 config.yml도 못 연다)
chown 65532:65532 "$POB_HOME/tunnel" && chmod 700 "$POB_HOME/tunnel"
if [ -f "$POB_HOME/tunnel/credentials.json" ]; then
  chown 65532:65532 "$POB_HOME/tunnel/credentials.json" && chmod 400 "$POB_HOME/tunnel/credentials.json"
fi
if [ -e "$POB_HOME/state/closed" ]; then echo "바깥 공개가 닫혀 있어요 — $POB_HOME/bin/restore.sh --check 뒤 --open"
elif [ ! -f "$POB_HOME/tunnel/config.yml" ]; then echo "주의: $POB_HOME/tunnel/config.yml이 없어요 — 터널 컨테이너가 뜨지 못해요 (deploy/tunnel.example.yml)"; fi

unit() { printf '%s\n' "$2" > "/etc/systemd/system/$1"; echo "씀: /etc/systemd/system/$1"; }
unit pob-deploy.service "[Unit]
Description=하루던전 자동 배포 확인
After=docker.service network-online.target

[Service]
Type=oneshot
Environment=POB_HOME=$POB_HOME
Nice=10
ExecStart=/bin/bash $POB_HOME/bin/deploy.sh
StandardOutput=append:$POB_HOME/logs/deploy.out.log
StandardError=append:$POB_HOME/logs/deploy.out.log"
unit pob-deploy.timer "[Unit]
Description=하루던전 자동 배포 확인 (${DEPLOY_INTERVAL:-180}초마다)

[Timer]
OnBootSec=120
OnUnitActiveSec=${DEPLOY_INTERVAL:-180}

[Install]
WantedBy=timers.target"
unit pob-backup.service "[Unit]
Description=하루던전 매일 백업

[Service]
Type=oneshot
Environment=POB_HOME=$POB_HOME
ExecStart=/bin/bash $POB_HOME/bin/backup.sh
StandardOutput=append:$POB_HOME/logs/backup.log
StandardError=append:$POB_HOME/logs/backup.log"
unit pob-backup.timer "[Unit]
Description=하루던전 매일 백업 (04:10 KST)

[Timer]
OnCalendar=*-*-* 04:10:00 Asia/Seoul
Persistent=true

[Install]
WantedBy=timers.target"
systemctl daemon-reload

if [ ! -s "$POB_HOME/state/live-commit" ]; then
  echo "첫 배포 ($BRANCH)… 로그: $POB_HOME/logs/deploy.log"
  POB_HOME="$POB_HOME" "$POB_HOME/bin/deploy.sh" --force ${FIRST_REF:+--ref "$FIRST_REF"} || true
fi
systemctl enable --now pob-deploy.timer pob-backup.timer

POB_HOME="$POB_HOME" "$POB_HOME/bin/status.sh"
