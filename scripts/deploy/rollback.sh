#!/bin/bash
# 하루던전 되돌리기 (docs/OPERATIONS.md "되돌리기") — 새 버전이 뜨긴 했는데 쓸 수 없을 때, 서버에 남은 앞 이미지로 바꾼다.
# 빌드하지 않는다. DB도 건드리지 않는다 — 마이그레이션은 더하기만 하므로 앞 버전이 새 DB를 연다(칸을 지우는 마이그레이션은 예외).
#
#   rollback.sh            직전에 돌던 버전으로
#   rollback.sh <커밋>      그 커밋의 이미지로 (남은 것: docker image ls pob-app)
#
# 되돌린 뒤 자동 배포는 main이 움직일 때까지 지금 main을 다시 올리지 않는다. 고친 커밋(또는 revert)을 머지하면 배포된다.
# 고친 커밋을 먼저 머지하고 불렀으면 그것도 멈춰 있다 — 끝에 나오는 안내대로 deploy.sh --force.
# 앞 버전이 안 뜨면 원래 버전을 다시 띄우고, 그것도 안 뜨면 바깥 공개를 닫는다. 공개가 닫혀 있었으면 닫힌 채다(restore.sh --open).
# 바꾸기 전에 앱 로그를 logs/app-<때>.log로 떠 둔다(컨테이너와 함께 사라진다).

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"
  local want commit tag bad bad_tag head held next="$STATE/compose.next.yaml" started

  exec 9> "$STATE/deploy.lock"
  flock -w 60 9 || { echo "배포가 도는 중이에요 — 끝난 뒤 다시 ($POB_HOME/logs/deploy.log)" >&2; return 1; }

  ! lost_db || { echo "DB가 없어요 — 복원부터 하세요 (restore.sh)" >&2; return 1; }
  bad=$(live_commit); bad_tag=$(live_tag)
  want="${1:-$(cat "$STATE/prev-commit" 2>/dev/null)}"
  [ -n "$want" ] || {
    echo "직전 버전을 몰라요 — 커밋을 주세요 (지금 ${bad:0:7}). 돌던 차례와 남은 이미지:" >&2
    grep -h '배포 끝' "$POB_HOME/logs/deploy.log" 2>/dev/null | tail -n 4 >&2; docker image ls pob-app >&2; return 2; }
  commit=$(git -C "$REPO" rev-parse --verify --quiet "$want^{commit}") || { echo "없는 커밋: $want" >&2; return 2; }
  tag="${commit:0:12}"
  [ "$commit" != "$bad" ] || { echo "이미 그 버전이에요: $tag" >&2; return 2; }
  docker image inspect "pob-app:$tag" >/dev/null 2>&1 || { echo "이미지가 없어요: pob-app:$tag" >&2; docker image ls pob-app >&2; return 2; }
  git -C "$REPO" show "$commit:deploy/compose.yaml" > "$next" || return 1

  trap '' HUP INT PIPE # 여기부터는 SSH가 끊겨도 끝까지 간다 — 중간에 멈추면 상태 파일이 도는 버전과 어긋난다
  # 타이머가 다시 올리지 않을 커밋을 바꾸기 전에 적는다 — 도중에 끊겨도 나쁜 버전이 돌아오지 않게
  timeout 20 git -C "$REPO" fetch --quiet origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH" 2>/dev/null
  head=$(git -C "$REPO" rev-parse "origin/$BRANCH")
  held=$(cat "$STATE/failed-commit" 2>/dev/null)
  echo "$head" > "$STATE/failed-commit"
  save_app_log

  started=$(date +%s)
  log "되돌리기 ${bad:0:7} → ${commit:0:7}" | tee -a "$POB_HOME/logs/deploy.log"
  # 터널은 그대로 둔다 — 앱만 바꾼다
  POB_TAG="$tag" compose "$next" up -d --no-deps app
  if ! healthy "$next" "$commit"; then
    log "앞 버전이 안 떠요 — 원래 버전(${bad:0:7})을 다시 띄움" | tee -a "$POB_HOME/logs/deploy.log"
    rm -f "$next"
    if [ -n "$held" ]; then echo "$held" > "$STATE/failed-commit"; else rm -f "$STATE/failed-commit"; fi
    POB_TAG="$bad_tag" compose "$LIVE_COMPOSE" up -d --no-deps app
    healthy "$LIVE_COMPOSE" "$bad" || {
      is_closed || close_public failed "되돌리기 ${commit:0:7} 실패, 원래 버전도 안 뜸" || log "터널을 멈추지 못했어요"
      write_status
      log "원래 버전도 안 떠서 공개를 닫아 둬요 — restore.sh로 배포 전 DB를 되돌려 보세요" | tee -a "$POB_HOME/logs/deploy.log"; }
    return 1
  fi
  mv "$next" "$LIVE_COMPOSE"
  set_live "$commit" "$tag"
  log "되돌림 끝 ${commit:0:7} ($(( $(date +%s) - started ))초)" | tee -a "$POB_HOME/logs/deploy.log"
  ! is_closed || log "공개는 닫혀 있어요 — restore.sh --check 뒤 --open"
  if [ "$commit" = "$head" ]; then # 다시 main으로 — 멈춰 둘 것이 없다
    rm -f "$STATE/failed-commit"; echo "$bad" > "$STATE/prev-commit"
    record_attempt "$commit" "$tag" succeeded null "$POB_HOME/logs/deploy.log"
    return 0
  fi
  # 직전으로 되돌린 뒤 한 번 더 부르면 나쁜 버전으로 돌아가지 않게
  rm -f "$STATE/prev-commit"
  record_attempt "$bad" "$bad_tag" rolled-back '"manual"' "$POB_HOME/logs/deploy.log"
  [ "$head" = "$bad" ] || log "main은 ${bad:0:7} 뒤로 ${head:0:7}까지 움직였어요. 그것도 멈춰 두었으니, 고친 커밋이면 $POB_HOME/bin/deploy.sh --force"
}

main "$@"
exit $?
