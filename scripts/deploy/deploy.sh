#!/bin/bash
# 하루던전 자동 배포 (docs/OPERATIONS.md) — launchd가 몇 분마다 부른다. main에 새 커밋이 있으면:
#   DB 백업 → 받기 → 의존성(잠금 파일이 바뀌었을 때만 npm ci, 아니면 지금 배포의 것을 APFS 복제) → 서버·웹 빌드
#   → 마이그레이션 → 새 배포로 바꾸고 재시작 → 상태 확인
# 빌드까지는 새 폴더에서만 하므로 실패해도 도는 서버는 그대로다. 바꾼 뒤 상태 확인이 실패하면 직전 배포로 되돌리고,
# 그래도 안 뜨면(이번에 마이그레이션이 돌았으면) 배포 전 백업으로 DB까지 되돌린다.
# 실패한 커밋은 main이 움직일 때까지 다시 빌드하지 않는다(--force로 다시).
#
#   deploy.sh               main의 새 커밋이 있으면 배포
#   deploy.sh --force       같은 커밋이어도·실패했던 커밋이어도 다시
#   deploy.sh --ref <ref>   main 대신 이 브랜치·커밋 (repo.git 안에 있어야 한다 — 시험용)
#
# 전체를 함수로 감싸 끝에서 부른다 — 배포 중에 이 파일이 바뀌어도(새 배포가 current가 되어도) bash가 읽다 말지 않게.

# 새 배포 폴더를 만든다 (도는 서버는 건드리지 않는다). 실패하면 step에 그 단계가 남는다
build_release() {
  step=backup
  : > "$STATE/pre-deploy-backup"
  if [ -f "$DB_FILE" ]; then
    log "DB 백업"
    snapshot_db pre-deploy "${target:0:7}" > "$STATE/pre-deploy-backup" || return 1
    cat "$STATE/pre-deploy-backup"
    prune "$HARU_HOME/backups/pre-deploy" "$KEEP_PRE_DEPLOY" 'haru-*.sqlite.gz'
  fi

  step=checkout
  log "받기 $target"
  mkdir -p "$rdir" && git -C "$HARU_HOME/repo.git" archive "$target" | tar -x -C "$rdir" || return 1
  echo "$target" > "$rdir/REVISION"
  ln -s "$HARU_HOME/shared/server.env" "$rdir/server/.env"

  step=dependencies
  local pkg
  for pkg in . server; do
    if [ -n "$prev" ] && [ -d "$prev/$pkg/node_modules" ] && cmp -s "$prev/$pkg/package-lock.json" "$rdir/$pkg/package-lock.json"; then
      log "의존성 $pkg: 잠금 파일 그대로 — 지금 배포의 것을 복제"
      cp -Rc "$prev/$pkg/node_modules" "$rdir/$pkg/node_modules" || return 1
    else
      log "의존성 $pkg: npm ci"
      (cd "$rdir/$pkg" && npm ci --no-audit --no-fund --loglevel=error) || return 1
    fi
  done

  step=build-server
  log "서버 빌드"
  (cd "$rdir/server" && npm run --silent build) || return 1

  step=build-web
  log "웹 빌드"
  # Metro 캐시(임시 폴더)를 워커들의 개발 서버와 나눠 쓰지 않게
  (cd "$rdir" && TMPDIR="$HARU_HOME/tmp/" EXPO_PUBLIC_API_BASE_URL=/api npx expo export --platform web --output-dir dist) || return 1
  # Expo 웹 내보내기는 @2x·@3x만 있는 그림(윤슬·장면)도 배율 없는 이름(…<hash>.png)으로 부른다 — 그 이름에 @3x(없으면 @2x)를 복제해 둔다
  find "$rdir/dist/assets" -name '*@3x.*' -o -name '*@2x.*' | sort -r | while read -r f; do
    base="${f/@3x./.}"; base="${base/@2x./.}"
    [ -e "$base" ] || cp -c "$f" "$base"
  done
  jq -n --arg commit "$target" --arg builtAt "$(now)" '{commit: $commit, builtAt: $builtAt}' > "$rdir/dist/version.json"

  step=migrate
  migrations_before=$(sqlite3 "$DB_FILE" 'select count(*) from __drizzle_migrations' 2>/dev/null || echo 0)
  log "마이그레이션"
  (cd "$rdir/server" && npm run --silent db:migrate) || return 1
  migrations_after=$(sqlite3 "$DB_FILE" 'select count(*) from __drizzle_migrations' 2>/dev/null || echo 0)
}

main() {
  # shellcheck source=lib.sh
  . "$(cd "$(dirname "$0")" && pwd)/lib.sh"

  local force=0 ref="" err
  target="" live="" release="" rdir="" step="" dlog="" prev="" migrations_before=0 migrations_after=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --force) force=1 ;;
      --ref) ref="$2"; shift ;;
      *) echo "모르는 옵션: $1" >&2; return 2 ;;
    esac
    shift
  done

  # 겹쳐 돌지 않게 (수동 실행과 launchd 실행)
  if ! mkdir "$STATE/deploy.lock" 2>/dev/null; then
    if kill -0 "$(cat "$STATE/deploy.lock/pid" 2>/dev/null)" 2>/dev/null; then return 0; fi
    rm -rf "$STATE/deploy.lock" && mkdir "$STATE/deploy.lock" || return 1
  fi
  echo $$ > "$STATE/deploy.lock/pid"
  trap 'rm -rf "$STATE/deploy.lock"' EXIT

  [ -d "$HARU_HOME/repo.git" ] || git clone --quiet --bare "$REPO_URL" "$HARU_HOME/repo.git"
  if ! err=$(git -C "$HARU_HOME/repo.git" fetch --quiet --prune origin "+refs/heads/$BRANCH:refs/heads/$BRANCH" 2>&1); then
    now > "$STATE/last-check"; echo "git fetch: $err" | head -c 300 > "$STATE/last-check-error"; write_status
    return 1
  fi
  now > "$STATE/last-check"; rm -f "$STATE/last-check-error"

  target=$(git -C "$HARU_HOME/repo.git" rev-parse --verify --quiet "${ref:-$BRANCH}^{commit}") || {
    echo "없는 ref: ${ref:-$BRANCH}" >&2; return 2; }
  live=$(live_commit)
  if [ "$force" = 0 ]; then
    [ "$target" = "$live" ] && { write_status; return 0; }
    [ "$target" = "$(cat "$STATE/failed-commit" 2>/dev/null)" ] && { write_status; return 0; }
  fi

  release="$(stamp)-${target:0:7}"
  rdir="$HARU_HOME/releases/$release"
  dlog="$HARU_HOME/logs/deploy/$release.log"
  [ -L "$HARU_HOME/current" ] && prev="$(cd "$HARU_HOME/current" && pwd -P)"
  local short_live="${live:0:7}"
  say() { log "$*" | tee -a "$dlog" >> "$HARU_HOME/logs/deploy.log"; }
  attempt() { # 결과 → last-attempt.json → status.json
    jq -n --arg at "$(now)" --arg commit "$target" --arg release "$release" --arg result "$1" --arg step "$step" --arg log "$dlog" \
      '{at: $at, commit: $commit, release: $release, result: $result, failedStep: (if $result == "succeeded" then null else $step end), log: $log}' \
      > "$STATE/last-attempt.json"
    write_status
  }

  say "배포 시작 ${target:0:7} (지금 ${short_live:-없음})"
  if ! build_release >> "$dlog" 2>&1; then
    say "실패 ($step) — 도는 서버(${short_live:-없음})는 그대로"
    echo "$target" > "$STATE/failed-commit"
    rm -rf "$rdir"
    attempt failed
    notify "배포 실패 (${target:0:7}, $step) — 도는 버전 그대로"
    return 1
  fi

  step=switch
  say "바꾸기 → $release"
  ln -sfn "$rdir" "$HARU_HOME/current.next" && mv -fh "$HARU_HOME/current.next" "$HARU_HOME/current"
  restart_server >> "$dlog" 2>&1
  if healthy "$target"; then
    now > "$STATE/live-at"
    rm -f "$STATE/failed-commit"
    step=done
    say "배포 끝 ${target:0:7}"
    attempt succeeded
    # 지금 것을 포함해 최근 배포 몇 개만 남긴다 (실패한 배포 폴더는 그때 지웠다)
    prune "$HARU_HOME/releases" "$KEEP_RELEASES" '*-*'
    prune "$HARU_HOME/logs/deploy" 60 '*.log'
    return 0
  fi

  # 새 서버가 안 떴다 → 직전 배포로
  step=health
  echo "$target" > "$STATE/failed-commit"
  if [ -z "$prev" ]; then
    say "상태 확인 실패, 되돌릴 배포가 없어요"
    attempt failed-down; notify "배포 실패 (${target:0:7}) — 되돌릴 배포 없음"; return 1
  fi
  say "상태 확인 실패 — 직전 배포 $(basename "$prev")로 되돌림"
  ln -sfn "$prev" "$HARU_HOME/current.next" && mv -fh "$HARU_HOME/current.next" "$HARU_HOME/current"
  restart_server >> "$dlog" 2>&1
  if healthy "$live"; then
    rm -rf "$rdir"
    attempt rolled-back; notify "배포 실패 (${target:0:7}) — 직전 버전으로 되돌림"; return 1
  fi
  if [ "$migrations_after" != "$migrations_before" ] && [ -s "$STATE/pre-deploy-backup" ]; then
    say "직전 배포도 안 떠요 — 이번 마이그레이션 전 DB로 되돌림"
    "$prev/scripts/deploy/restore.sh" "$(cat "$STATE/pre-deploy-backup")" >> "$dlog" 2>&1
    if healthy "$live"; then
      rm -rf "$rdir"
      attempt rolled-back-with-db; notify "배포 실패 (${target:0:7}) — 직전 버전·DB로 되돌림"; return 1
    fi
  fi
  attempt failed-down
  notify "배포 실패 — 서버가 안 떠요. state/status.json을 보세요"
  return 1
}

main "$@"
exit $?
