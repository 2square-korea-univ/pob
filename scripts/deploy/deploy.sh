#!/bin/bash
# 하루던전 자동 배포 (docs/OPERATIONS.md) — systemd 타이머 pob-deploy.timer가 몇 분마다 부른다. main에 새 커밋이 있으면:
#   DB 백업 → 받기 → 이미지 빌드(잠금 파일이 그대로면 의존성 층을 다시 쓴다) → 마이그레이션 → 교체 → 상태 확인
# 빌드·마이그레이션까지는 도는 컨테이너를 건드리지 않는다. 교체 뒤 상태 확인이 실패하면 직전 이미지로 되돌리고,
# 그래도 안 뜨면(이번에 마이그레이션이 돌았으면) 배포 전 백업으로 DB까지 되돌린다.
# 실패한 커밋은 main이 움직일 때까지 다시 빌드하지 않는다(--force로 다시).
#
#   deploy.sh               main의 새 커밋이 있으면 배포
#   deploy.sh --force       같은 커밋이어도·실패했던 커밋이어도 다시
#   deploy.sh --ref <ref>   main 대신 이 브랜치·커밋 (repo에 있어야 한다 — 시험용)
#
# 전체를 함수로 감싸 끝에서 부른다 — 배포 중에 이 파일이 바뀌어도 bash가 읽다 말지 않게.

# 새 이미지를 만든다 (도는 컨테이너는 그대로). 실패하면 step에 그 단계가 남는다
build_release() {
  step=backup
  : > "$STATE/pre-deploy-backup"
  if [ -f "$DB_FILE" ]; then
    log "DB 백업"
    snapshot_db pre-deploy "$tag" > "$STATE/pre-deploy-backup" || return 1
    cat "$STATE/pre-deploy-backup"
    prune "$POB_HOME/backups/pre-deploy" "$KEEP_PRE_DEPLOY" 'haru-*.sqlite.gz'
  fi

  step=checkout
  log "받기 $target"
  git -C "$REPO" checkout --quiet --detach --force "$target" && git -C "$REPO" clean -fdxq || return 1
  cp "$REPO/deploy/compose.yaml" "$STATE/compose.next.yaml" || return 1
  stay_home_without_consent "$target" "$STATE/compose.next.yaml" || return 1

  step=build
  log "이미지 빌드 pob-app:$tag"
  # BuildKit: Dockerfile의 캐시 마운트(Metro 변환 캐시)가 BuildKit에만 있다
  DOCKER_BUILDKIT=1 docker build --pull=false --build-arg COMMIT="$target" -t "pob-app:$tag" "$REPO" || return 1

  step=migrate
  migrations_before=$(as_app sqlite3 "$DB_FILE" 'select count(*) from __drizzle_migrations' 2>/dev/null || echo 0)
  log "마이그레이션"
  POB_TAG="$tag" compose "$STATE/compose.next.yaml" run --rm --no-deps -T app node dist/migrate.js || return 1
  migrations_after=$(as_app sqlite3 "$DB_FILE" 'select count(*) from __drizzle_migrations' 2>/dev/null || echo 0)
}

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"

  local force=0 ref="" err
  target="" tag="" live="" prev_tag="" release="" step="" dlog="" migrations_before=0 migrations_after=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --force) force=1 ;;
      --ref) ref="$2"; shift ;;
      *) echo "모르는 옵션: $1" >&2; return 2 ;;
    esac
    shift
  done

  # 겹쳐 돌지 않게 (타이머와 손으로 돌린 것)
  exec 9> "$STATE/deploy.lock"
  flock -n 9 || return 0
  drop_old_backups

  [ -d "$REPO/.git" ] || git clone --quiet "$REPO_URL" "$REPO"
  if ! err=$(git -C "$REPO" fetch --quiet --prune origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH" 2>&1); then
    now > "$STATE/last-check"; echo "git fetch: $err" | head -c 300 > "$STATE/last-check-error"; write_status
    return 1
  fi
  now > "$STATE/last-check"; rm -f "$STATE/last-check-error"

  target=$(git -C "$REPO" rev-parse --verify --quiet "${ref:-origin/$BRANCH}^{commit}") || {
    echo "없는 ref: ${ref:-origin/$BRANCH}" >&2; write_status; return 2; }
  live=$(live_commit)
  prev_tag=$(live_tag)
  if [ "$force" = 0 ]; then
    [ "$target" = "$live" ] && { write_status; return 0; }
    [ "$target" = "$(cat "$STATE/failed-commit" 2>/dev/null)" ] && { write_status; return 0; }
  fi

  tag="${target:0:12}"
  release="$(stamp)-${target:0:7}"
  dlog="$POB_HOME/logs/deploy/$release.log"
  local short_live="${live:0:7}"
  say() { log "$*" | tee -a "$dlog" >> "$POB_HOME/logs/deploy.log"; }
  attempt() { # 결과 → last-attempt.json → status.json
    local failed_step="\"$step\""
    [ "$1" = succeeded ] && failed_step=null
    record_attempt "$target" "$tag" "$1" "$failed_step" "$dlog"
  }

  say "배포 시작 ${target:0:7} (지금 ${short_live:-없음})"
  if ! build_release >> "$dlog" 2>&1; then
    say "실패 ($step) — 도는 버전(${short_live:-없음})은 그대로"
    echo "$target" > "$STATE/failed-commit"
    attempt failed
    notify "배포 실패 (${target:0:7}, $step) — 도는 버전 그대로"
    return 1
  fi

  step=switch
  say "교체 → pob-app:$tag"
  POB_TAG="$tag" compose "$STATE/compose.next.yaml" up -d --remove-orphans >> "$dlog" 2>&1
  if healthy "$STATE/compose.next.yaml" "$target"; then
    mv "$STATE/compose.next.yaml" "$LIVE_COMPOSE"
    set_live "$target" "$tag"
    [ -z "$live" ] || [ "$live" = "$target" ] || echo "$live" > "$STATE/prev-commit"   # rollback.sh가 돌아갈 곳
    rm -f "$STATE/failed-commit"
    # 동의를 묻지 않는 버전(git revert)의 스크립트로는 바꾸지 않는다 — 외부 AI를 끌 줄 몰라서 다음 배포가 켠 채 띄운다
    if asks_consent "$target"; then install -m 755 "$REPO"/scripts/deploy/*.sh "$POB_HOME/bin/"
    else say "스크립트는 지금 것을 그대로 둠 (외부 AI를 끄고 띄운 버전)"; fi
    step=done
    say "배포 끝 ${target:0:7}"
    attempt succeeded
    # 지금 것과 최근 몇 개만 남긴다 (다른 서비스의 이미지·빌드 캐시는 건드리지 않는다)
    docker image ls pob-app --format '{{.CreatedAt}}|{{.Tag}}' | sort -r | cut -d'|' -f2 | grep -vx -e live -e "$tag" -e "$prev_tag" \
      | tail -n +"$KEEP_IMAGES" | while read -r old; do docker rmi "pob-app:$old" >/dev/null 2>&1 || true; done
    prune "$POB_HOME/logs/deploy" 60 '*.log'
    return 0
  fi

  # 새 컨테이너가 안 떴다 → 직전 이미지로
  step=health
  echo "$target" > "$STATE/failed-commit"
  rm -f "$STATE/compose.next.yaml"
  if [ -z "$prev_tag" ] || [ ! -f "$LIVE_COMPOSE" ]; then
    say "상태 확인 실패, 되돌릴 버전이 없어요"
    attempt failed-down; notify "배포 실패 (${target:0:7}) — 되돌릴 버전 없음"; return 1
  fi
  say "상태 확인 실패 — 직전 이미지 pob-app:$prev_tag로 되돌림"
  if ! stay_home_without_consent "$live" "$LIVE_COMPOSE" >> "$dlog" 2>&1; then
    say "직전 버전은 동의를 묻지 않는데 외부 AI를 끄지 못해 켜지 않아요"
    attempt failed-down; notify "배포 실패 (${target:0:7}) — 외부 AI를 끄지 못해 직전 버전을 켜지 않았어요"; return 1
  fi
  POB_TAG="$prev_tag" compose "$LIVE_COMPOSE" up -d --remove-orphans >> "$dlog" 2>&1
  if healthy "$LIVE_COMPOSE" "$live"; then
    attempt rolled-back; notify "배포 실패 (${target:0:7}) — 직전 버전으로 되돌림"; return 1
  fi
  if [ "$migrations_after" != "$migrations_before" ] && [ -s "$STATE/pre-deploy-backup" ]; then
    say "직전 버전도 안 떠요 — 이번 마이그레이션 전 DB로 되돌림"
    POB_DEPLOY_LOCKED=1 "$POB_HOME/bin/restore.sh" "$(cat "$STATE/pre-deploy-backup")" >> "$dlog" 2>&1
    if healthy "$LIVE_COMPOSE" "$live"; then
      attempt rolled-back-with-db; notify "배포 실패 (${target:0:7}) — 직전 버전·DB로 되돌림"; return 1
    fi
  fi
  attempt failed-down
  notify "배포 실패 — 앱이 안 떠요. $STATE/status.json"
  return 1
}

main "$@"
exit $?
