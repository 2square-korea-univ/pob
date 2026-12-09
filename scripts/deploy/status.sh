#!/bin/bash
# 하루던전 운영 상태 한눈에 (docs/OPERATIONS.md) — 지금 도는 커밋, 마지막 배포 시도·실패 단계, 마지막 백업, launchd 작업, 상태 확인.
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
write_status
jq . "$STATE/status.json"
echo "── launchd (PID · 마지막 종료 코드 · 라벨)"
launchctl list | grep -F "$LABEL." || echo "(등록된 작업 없음)"
printf '── 상태 확인 %s/api/health → ' "$LOCAL_URL"
curl -fsS -m 5 "$LOCAL_URL/api/health" || echo "응답 없음"
echo
[ -n "$PUBLIC_URL" ] && { printf '── 공개 주소 %s/version.json → ' "$PUBLIC_URL"; curl -fsS -m 10 "$PUBLIC_URL/version.json" || echo "응답 없음"; echo; }
echo "── 최근 배포 로그"
tail -n 5 "$HARU_HOME/logs/deploy.log" 2>/dev/null
