#!/bin/bash
# 하루던전 운영 상태 한눈에 (docs/OPERATIONS.md) — 지금 도는 커밋, 마지막 배포 시도·실패 단계, 마지막 백업, 컨테이너, 타이머.
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
write_status
cat "$STATE/status.json"
if is_closed; then echo "── 바깥 공개가 닫혀 있어요 — $(closed_line 3) ($(closed_line 1), $(closed_line 2)). restore.sh --check로 보고 --open으로 열어요"; fi
echo "── 컨테이너 (pob)"
docker compose -p "$COMPOSE_PROJECT" ps --format 'table {{.Name}}\t{{.Image}}\t{{.Status}}'
echo "── 타이머"
systemctl list-timers --all --no-pager 'pob-*' | head -n 4
[ -f "$LIVE_COMPOSE" ] && { printf '── /version.json → '; app_get "$LIVE_COMPOSE" /version.json || echo "응답 없음"; }
[ -n "$PUBLIC_URL" ] && ! is_closed && { printf '── 공개 주소 %s/api/health → ' "$PUBLIC_URL"; curl -fsS -m 10 "$PUBLIC_URL/api/health" || echo "응답 없음"; echo; }
if [ -f "$LIVE_COMPOSE" ]; then
  echo "── 앱 상태 (issues가 비어야 정상, 뜻은 docs/OPERATIONS.md \"상태 점검\")"
  compose "$LIVE_COMPOSE" exec -T app node -e \
    "fetch('http://127.0.0.1:'+process.env.PORT+'/api/admin/status',{headers:{Authorization:'Bearer '+process.env.ADMIN_TOKEN}}).then(r=>r.json()).then(j=>console.log(JSON.stringify(j,null,2)),()=>console.log('응답 없음'))"
fi
echo "── 최근 배포"
tail -n 5 "$POB_HOME/logs/deploy.log" 2>/dev/null
