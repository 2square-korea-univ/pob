#!/bin/bash
# 복원하는 동안과 그 뒤에 밖에서 앱에 닿지 않는지, 점검을 마친 --open으로만 다시 열리는지 본다 (docs/OPERATIONS.md "백업과 복원").
# 진짜 restore.sh·deploy.sh·rollback.sh·backup.sh를 진짜 docker compose와 앱 이미지로 돌린다. 리눅스에서 root로. 운영 서버에서는 돌리지 않는다.
#
#   POB_TEST_IMAGE=pob-app:<태그> scripts/tests/restore-public.sh [manual|locked|stopped|killed|auto|failed|backup|expired|paused|partial|reopen|claimed|overlap|first…]…   (안 주면 모두, 함께 돈다)
#   POB_TEST_OLD=<폴더>  공개를 닫을 줄 모르는 앞 버전(a1c0a05 등)의 scripts/deploy, deploy/compose.yaml, app/dist, app/drizzle.
#                        첫 전환 묶음(first|firstfail|firstdown|firstold)은 이것이 있어야 돈다. 앞 스크립트를 bin/에, 앞 앱을 띄워 두고 시작한다
#   POB_TEST_APP=<폴더>  이미지에 이 폴더의 dist/와 drizzle/을 얹는다 — 이미지를 새로 만들지 않고 지금 코드를 볼 때
#   POB_TEST_DIR=<폴더>  임시 운영 폴더를 둘 곳. Docker도 같은 경로로 보는 곳이어야 한다 (기본 /tmp)
#
# 임시 운영 폴더와 따로 지은 compose 이름을 쓰고, 자료는 모두 지어낸 것이다. 흉내 낸 것: 터널(설정이 없으면 끝나는 작은 중계기 — 진짜
# cloudflared도 설정이 없으면 끝난다), systemd 타이머(deploy.sh를 바로 부른다), docker build(있는 이미지에 이름만 단다).
# 틀리면 1이고, 그때는 임시 폴더를 남긴다.

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PROJECT="" IMAGE="$POB_TEST_IMAGE" APP="$POB_TEST_APP" DIR="${POB_TEST_DIR:-/tmp}"

say() { printf '\n== %s %s\n' "$(date +%T)" "$*"; }
want() { if [ "$2" = "$3" ]; then echo "맞음  $1: $2"; else echo "다름! $1: $2 (기대 $3)"; bad=1; fi; }
# 끝 코드를 견주고, 다르면 찍은 말도 보인다. OUT에 남는다
expect() { local code="$1" got; shift; OUT=$("$@" 2>&1); got=$?; want "${1##*/} ${*:2} 끝 코드" "$got" "$code" | sed "s#$H/##g"; [ "$got" = "$code" ] || { bad=1; printf '%s\n' "$OUT" | tail -n 25; }; }
said() { want "말함 '$1'" "$(grep -c -- "$1" <<< "$OUT" | sed 's/^[1-9].*/예/')" 예; }

# ── 앱이 있는 운영 폴더 ──
dc() { POB_TAG="$(cat "$H/state/live-tag")" docker compose -p "$PROJECT" -f "$H/state/compose.yaml" "$@" 2>&1; }
running() { [ -n "$(docker ps -q --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=$1")" ] && echo 돎 || echo 멈춤; }
address() { docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$PROJECT-$1-1" 2>/dev/null; }
status_of() { local ip; ip=$(address "$1"); [ -n "$ip" ] && curl -s -o "$H/body" -w '%{http_code}' -m 5 "http://$ip:$2$3" || true; }
outside() { status_of tunnel 8090 "/api${1:-/health}" | grep -v '^000$' || echo 닿지않음; }
inside() { status_of app 8080 "/api${1:-/health}" | grep -v '^000$' || echo 안뜸; }
wait_app() { for _ in $(seq 60); do [ "$(inside)" != 200 ] || return 0; sleep 0.5; done; want "앱" "$(inside)" 200; }
wait_out() { for _ in $(seq 20); do [ "$(outside)" != 200 ] || break; sleep 0.5; done; outside; }
opened() { want "밖에서 ($1)" "$(wait_out)" 200; want "닫힘 표시" "$([ -e "$H/state/closed" ] && echo 있음 || echo 없음)" 없음; }
closed() { want "밖에서 ($1)" "$(outside)" 닿지않음; want "단계" "$(sed -n 1p "$H/state/closed" 2>/dev/null)" "$2"; }
q() { setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp sqlite3 "$H/data/haru-dungeon.sqlite" "$1"; }
inode() { stat -c '%i' "$H/data/haru-dungeon.sqlite"; }
api() { curl -s -m 10 -X "$2" -H 'content-type: application/json' ${1:+-H "authorization: Bearer $1"} ${4:+-d "$4"} "http://$(address app):8080/api$3"; }
field() { python3 -I -c 'import functools, json, sys; print(functools.reduce(lambda v, k: v[k], sys.argv[1:], json.load(sys.stdin)))' "$@"; }
newest() { find "$H/backups/$1" -mindepth 1 -maxdepth 1 | sort | tail -n 1; }
# 다음 백업의 때가 앞의 것과 겹치지 않게 (때는 초까지이고, 가상 머신의 시계는 뒤로 맞춰지기도 한다)
tick() { until [[ "$(date -u +%Y%m%d-%H%M%S)" > "$(find "$H"/backups/{daily,photos} -mindepth 1 -maxdepth 1 -printf '%f\n' 2>/dev/null | sed 's/^haru-//' | cut -c1-15 | sort | tail -n 1)" ]]; do sleep 0.2; done; }
restore() { "$H/bin/restore.sh" "$@"; }

install_app() {
  H="$1" PROJECT="pobtest$$$2" ADMIN=$(openssl rand -hex 32)
  export POB_HOME="$H" CLOUDFLARED_IMAGE="$IMAGE"
  mkdir -p "$H"/{bin,data,state/public,tunnel,shim,versions}; chmod 711 "$H"; chown 1000:1000 "$H/data"; chmod 700 "$H/data"
  install -m 755 "$ROOT"/scripts/deploy/*.sh "$H/bin/"
  echo tunnel > "$H/tunnel/config.yml"; chmod -R a+rX "$H/tunnel"
  printf 'REPO_URL=%s/origin.git\nBRANCH=main\nAPP_UID=1000\nCOMPOSE_PROJECT=%s\nCLOUDFLARED_IMAGE=%s\nHEALTH_TIMEOUT=12\n' "$H" "$PROJECT" "$IMAGE" > "$H/deploy.env"
  ( umask 077; printf 'CORS_ORIGIN=http://localhost\nJWT_SECRET=%s\nADMIN_TOKEN=%s\nTRUST_PROXY=true\nLLM_PROVIDER=mock\nSTAT_DECIDER=keyword\nAVATAR_SELFIE=off\n' "$(openssl rand -hex 32)" "$ADMIN" > "$H/app.env" )
  cat > "$H/tunnel.mjs" <<'JS'
import fs from 'node:fs';
import http from 'node:http';
fs.readFileSync(process.argv[process.argv.indexOf('--config') + 1]); // 없으면 여기서 끝난다
process.on('SIGTERM', () => process.exit(0));
http.createServer((req, res) => {
  const to = http.request({ host: 'app', port: 8080, path: req.url, method: req.method, headers: req.headers }, (from) => {
    res.writeHead(from.statusCode, from.headers);
    from.pipe(res);
  });
  to.on('error', () => res.writeHead(502).end());
  req.pipe(to);
}).listen(8090);
JS
  # docker build만 바꿔 끼운다. 이 기계의 다른 pob-app 이미지는 보이지도 지워지지도 않게 한다
  cat > "$H/shim/docker" <<SH
#!/bin/bash
case "\$1 \$2" in
  "build "*) while [ "\$1" != -t ]; do shift; done; [ ! -x "$H/on-build" ] || "$H/on-build"; echo "\$2" >> "$H/tags"; exec $(command -v docker) tag "$IMAGE" "\$2" ;;
  "image ls"|"rmi "*) exit 0 ;;
esac
echo "\$*" >> "$H/calls"
[ "\$KILL_AT" != "docker \$6" ] || { kill -9 \$PPID; exit 1; }
[[ ! -x "$H/on-up" || " \$* " != *" up -d "* ]] || "$H/on-up"
exec $(command -v docker) "\$@"
SH
  local tool; for tool in mv cp; do cat > "$H/shim/$tool" <<SH
#!/bin/bash
# 마지막 인자가 \$KILL_AT으로 시작하면 하기 전에, \$KILL_AFTER면 한 뒤에 부른 스크립트를 죽인다
[[ -z "\$KILL_AT" || "$tool \${!#}" != "\$KILL_AT"* ]] || { kill -9 \$PPID; exit 1; }
$(command -v "$tool") "\$@"; code=\$?
[[ -z "\$KILL_AFTER" || "$tool \${!#}" != "\$KILL_AFTER"* ]] || kill -9 \$PPID
exit \$code
SH
  done
  chmod 755 "$H"/shim/*
  compose_to "$H/state/compose.yaml" first; echo '{"commit":"first"}' > "$H/versions/first.json"
  echo first > "$H/state/live-commit"; echo "${IMAGE##*:}" > "$H/state/live-tag"
  PATH="$H/shim:$PATH"
  dc up -d > "$H/up.log" || { cat "$H/up.log"; bad=1; }
  [ ! -f /.dockerenv ] || docker network connect "${PROJECT}_pob" "$(hostname)"
  wait_app; want "밖에서 (처음)" "$(wait_out)" 200
}
# 저장소의 compose.yaml에 시험용 자리만 더한다: compose_to <파일> <버전> [마이그레이션 폴더]
compose_to() {
  python3 -I - "$ROOT/deploy/compose.yaml" "$1" "$H" "$2" "$APP" "${3:-${APP:+$APP/drizzle}}" <<'PY'
import sys
source, out, home, version, app, drizzle = sys.argv[1:]
text = open(source).read()
data, tunnel, config = '      - ${POB_HOME:?}/data:/data\n', '    command: tunnel ', '      - ${POB_HOME:?}/tunnel:/etc/cloudflared:ro\n'
assert text.count(data) == text.count(tunnel) == text.count(config) == 1
extra = f'      - {home}/versions/{version}.json:/app/dist/version.json:ro\n'
extra += f'      - {app}/dist:/app/server/dist:ro\n' if app else ''
extra += f'      - {drizzle}:/app/server/drizzle:ro\n' if drizzle else ''
text = text.replace(data, data + extra).replace(tunnel, '    entrypoint: [node, /tunnel.mjs]\n' + tunnel)
open(out, 'w').write(text.replace(config, config + f'      - {home}/tunnel.mjs:/tunnel.mjs:ro\n'))
PY
}

# 사람 하나: 광장 글과 운영자가 확인한 사진, 공유 카드. <이름>_TOKEN·_ID·_PHOTO·_POST·_CARD에 남는다
person() {
  local who="$1" made token photo post card
  made=$(api '' POST /auth/anonymous '{}'); token=$(field token <<< "$made")
  api "$token" PUT /plaza/me '{"region":"서울 마포구"}' > /dev/null
  q "UPDATE users SET created_at = '2026-01-01T00:00:00.000Z' WHERE id = '$(field user id <<< "$made")';"
  photo=$(api "$token" POST /plaza/photos "{\"data\":\"$(base64 -w0 "$ROOT/server/tests/fixtures/plaza-48x32.jpg")\"}" | field photo id)
  post=$(api "$token" POST /plaza/posts "{\"hobbyId\":\"running\",\"region\":\"서울 마포구\",\"title\":\"같이 달려요 $who\",\"body\":\"천천히 달려요.\",\"contact\":\"https://open.kakao.com/o/example\",\"photoIds\":[\"$photo\"],\"detail\":{\"kind\":\"meetup\",\"startsAt\":\"$(date -d '+3 days' +%F)T19:30\",\"online\":false},\"adultConfirmed\":false}" | field post id)
  api "$ADMIN" POST "/admin/plaza/photos/$photo/approve" > /dev/null
  card=$(api "$token" POST /adventures/generate '{"rawText":"한강에서 5km 뛰었다"}' | field adventure id)
  api "$token" POST "/adventures/$card/share" > /dev/null
  printf -v "${who}_TOKEN" %s "$token"; printf -v "${who}_ID" %s "$(field user id <<< "$made")"
  printf -v "${who}_PHOTO" %s "$photo"; printf -v "${who}_POST" %s "$post"; printf -v "${who}_CARD" %s "$card"
}
photo() { local got; got=$("$1" "/plaza/photos/$2"); [ "$got" != 200 ] || cmp -s "$H/body" "$ROOT/server/tests/fixtures/plaza-48x32.jpg" || got="다른 그림"; echo "$got"; }

# 저절로든 손으로든 터널이나 앱이 다시 켜지는 길을 모두 해 본다
try_to_open() {
  local phase="$1"
  dc start tunnel > /dev/null; sleep 1; closed "tunnel만 켬" "$phase"
  dc up -d > /dev/null; closed "compose up" "$phase"
  dc restart > /dev/null; closed "compose restart" "$phase"
  dc up -d --force-recreate > /dev/null; closed "새 컨테이너로" "$phase"
  wait_app; docker exec "$PROJECT-app-1" node -e 'process.kill(1, "SIGTERM")'; sleep 1; wait_app
  want "Docker가 저절로 다시 켠 수" "$(docker inspect -f '{{.RestartCount}}' "$PROJECT-app-1")" 1; closed "앱이 끝났다 다시 뜸" "$phase"
  expect 0 "$H/bin/deploy.sh"; closed "배포 타이머" "$phase"
  # 앞 스크립트의 타이머는 터널을 멈출 줄 모른다 — 설정이 없어 켜지자마자 끝나기를 되풀이할 뿐이다
  ! grep -q POB_CAN_CLOSE "$H/bin/lib.sh" || want "타이머 뒤 터널" "$(running tunnel)" 멈춤
  wait_app; expect 0 "$H/bin/backup.sh"; closed "매일 백업" "$phase"
}

# ── 묶음 ──
manual() {
  install_app "$1" m; person KEEP; person LEAVE; person REJECT
  expect 0 "$H/bin/backup.sh"; local backup photos wrong; backup=$(newest daily) photos=$(newest photos)

  say "시작하지 않는 것 — 공개도 DB도 그대로"
  local at; at=$(inode)
  expect 2 restore "$H/없는-파일.gz"; expect 2 restore; expect 2 restore "$backup" "$H/없는-폴더"
  head -c 2000 "$backup" > "$H/cut.sqlite.gz"; expect 2 restore "$H/cut.sqlite.gz"
  echo 'not a database' | gzip > "$H/text.sqlite.gz"; expect 2 restore "$H/text.sqlite.gz"
  mkdir "$H/other"; expect 2 restore "$backup" "$H/other"
  want DB "$(inode)" "$at"; want "남은 준비본" "$(find "$H/backups/tmp" -mindepth 1 | wc -l)" 0; opened "입력 오류 뒤"
  expect 0 restore --check; said "공개가 열려 있어요"

  say "정상 복원 — 끝나도 닫힌 채, 다시 켜지는 어떤 길로도 열리지 않음"
  api "$LEAVE_TOKEN" DELETE /me > /dev/null; api "$ADMIN" POST "/admin/plaza/photos/$REJECT_PHOTO/reject" > /dev/null
  expect 0 restore "$backup" "$photos"; said "restore.sh --open"; closed "복원 뒤" done
  want "안에서" "$(inside)" 200; want "터널 설정" "$(ls "$H/tunnel")" config.yml.closed
  try_to_open done

  say "점검 — 걸리면 열리지 않음"
  mv "$H/data/plaza-photos-gated/$KEEP_PHOTO.jpg" "$H/kept.jpg"
  expect 1 restore --open; said "걸림  사진 .*어디에도 없음 1"; closed "사진이 없을 때" done; mv "$H/kept.jpg" "$H/data/plaza-photos-gated/$KEEP_PHOTO.jpg"
  q "INSERT INTO plaza_photos (id, user_id, post_id, mime, bytes, width, height, position, created_at, review, review_gate)
     SELECT id, user_id, post_id, mime, 339, 48, 32, 5, '2026-12-25', 'approved', 1 FROM plaza_rejected_photos;"
  want "되살린 것으로 한 내린 사진" "$(q "SELECT count(*) FROM plaza_photos WHERE id = '$REJECT_PHOTO'")" 1
  expect 1 restore --check; said "내린 사진 1"; q "DELETE FROM plaza_photos WHERE id = '$REJECT_PHOTO';"
  q "CREATE TEMP TABLE back AS SELECT * FROM users WHERE id = '$KEEP_ID'; UPDATE back SET id = '$LEAVE_ID'; INSERT INTO users SELECT * FROM back;"
  expect 1 restore --open; said "지운 계정 1"; closed "지운 계정만 되살아났을 때" done; q "DELETE FROM users WHERE id = '$LEAVE_ID';"
  cp "$H/state/live-commit" "$H/live-commit"; echo 다른-버전 > "$H/state/live-commit"; expect 1 restore --open; said "앱이 안 떠요"; closed "적어 둔 버전이 아닐 때" done; cat "$H/live-commit" > "$H/state/live-commit"
  mv "$H/bin/backup.sh" "$H/backup.sh"; echo '{}' > "$H/state/last-backup.json"; expect 1 restore --open; said "새 백업이 되지 않아요"; closed "백업이 안 될 때" done; mv "$H/backup.sh" "$H/bin/backup.sh"
  dc stop app > /dev/null; chmod 000 "$H/data"; expect 1 restore --open; closed "앱이 안 뜰 때" done; chmod 700 "$H/data"
  mv "$H/tunnel/config.yml.closed" "$H/config.yml"; expect 1 restore --open; said "터널 설정이 없어"; closed "터널 설정이 없을 때" done; mv "$H/config.yml" "$H/tunnel/config.yml.closed"

  say "점검만으로는 열리지 않고, --open으로만 열림"
  expect 0 restore --check; said "사람이 볼 것"; closed "점검 뒤" done
  expect 0 restore --open; opened "연 뒤"; want "터널 설정" "$(ls "$H/tunnel")" config.yml
  want "정상 사진 (같은 바이트)" "$(photo outside "$KEEP_PHOTO")" 200; want "내린 사진" "$(photo outside "$REJECT_PHOTO")" 404; want "지운 계정의 사진" "$(photo outside "$LEAVE_PHOTO")" 404
  want "지운 계정" "$(q "SELECT count(*) FROM users WHERE id = '$LEAVE_ID'")" 0
  expect 0 restore --open; opened "한 번 더 열어도"; expect 0 "$H/bin/backup.sh"
  expect 0 "$H/bin/status.sh"
}

# 배포가 도는 동안(잠금)에는 60초 기다렸다 시작하지 않는다
locked() {
  install_app "$1" l; person KEEP; expect 0 "$H/bin/backup.sh"
  ( flock 9; sleep 70 ) 9> "$H/state/deploy.lock" & sleep 0.3
  ( "$H/bin/restore.sh" --close > /dev/null 2>&1; echo $? > "$H/close.code" ) &
  expect 2 restore "$(newest daily)"; said "배포나 복원이 도는 중"; wait; want "restore.sh --close 끝 코드" "$(cat "$H/close.code")" 2; opened "잠긴 뒤"
}

stopped() {
  install_app "$1" s; person KEEP; person LEAVE; expect 0 "$H/bin/backup.sh"
  local backup at card; backup=$(newest daily)
  api "$LEAVE_TOKEN" DELETE /me > /dev/null; api "$KEEP_TOKEN" DELETE "/adventures/$KEEP_CARD/share" > /dev/null; at=$(inode)

  say "내린 공유 카드가 되살아나면 멈춤 → 복원을 그만두고 그대로 엶"
  expect 1 restore "$backup"; said "내렸을 수 있는 공유 카드"; closed "멈춘 뒤" stopped; want DB "$(inode)" "$at"; want "안에서" "$(inside)" 200
  try_to_open stopped
  expect 0 restore --open; opened "그만둔 뒤"; want DB "$(inode)" "$at"; want "내린 카드" "$(q "SELECT count(*) FROM feed_posts WHERE adventure_id = '$KEEP_CARD'")" 0

  say "지운 계정의 표식이 없으면 멈춤 → 모자란 채 복원 → 확인했다고 해야만 엶"
  q "DELETE FROM gone_marks WHERE kind = 'account';"
  expect 1 restore "$backup"; said "지운 계정이나 사진을 다 알 수 없어요"; want DB "$(inode)" "$at"; closed "멈춘 뒤" stopped
  expect 4 restore --incomplete "$backup"; closed "모자란 채 복원한 뒤" incomplete; want "바뀐 DB" "$([ "$(inode)" != "$at" ] && echo 예)" 예
  try_to_open incomplete
  expect 1 restore --open; said "걸림"; closed "확인 없이" incomplete
  want "숨긴 카드" "$(q "SELECT visibility FROM feed_posts WHERE adventure_id = '$KEEP_CARD'")" restore
  want "확인 전 사진" "$(q "SELECT group_concat(DISTINCT review) FROM plaza_photos")" pending
  say "그 위에 다시 하다 멈춰도 모자란 것은 남음"
  api "$LEAVE_TOKEN" DELETE /me > /dev/null; q "DELETE FROM gone_marks;"; expect 1 restore "$backup"; closed "다시 하다 멈춤" stopped; expect 1 restore --open; closed "확인 없이" stopped
  expect 0 restore --open --incomplete; opened "확인한 뒤"; want "확인 전 사진은 밖에서" "$(photo outside "$KEEP_PHOTO")" 404
}

killed() {
  install_app "$1" k; person KEEP; person LEAVE; expect 0 "$H/bin/backup.sh"
  local backup at db="$H/data/haru-dungeon.sqlite" when; backup=$(newest daily)
  api "$LEAVE_TOKEN" DELETE /me > /dev/null
  die() { OUT=$(env "$@" "$H/bin/restore.sh" "$backup" 2>&1); want "죽음 ($1)" $? 137; }

  say "닫기를 시작하자마자 죽음 — 타이머가 마저 닫음"
  at=$(inode); die "KILL_AT=docker stop"; want DB "$(inode)" "$at"
  expect 0 "$H/bin/deploy.sh"; closed "타이머 뒤" restoring; want "터널" "$(running tunnel)" 멈춤

  for when in "KILL_AT=cp $H/backups/pre-restore/" "KILL_AT=mv $db"; do
    say "DB를 바꾸기 전에 죽음 — $(sed "s#$H/##" <<< "$when")"
    at=$(inode); die "$when"; closed "죽은 뒤" restoring; want DB "$(inode)" "$at"; want "앱" "$(running app)" 멈춤
    expect 0 "$H/bin/deploy.sh"; closed "타이머 뒤" restoring
    expect 0 restore --open; said "모자란 채 놓인 DB가 아님"; opened "그대로 엶"; want DB "$(inode)" "$at"
    want "지운 계정" "$(q "SELECT count(*) FROM users WHERE id = '$LEAVE_ID'")" 0; want "정상 사진" "$(photo outside "$KEEP_PHOTO")" 200
  done

  say "DB를 바꾼 바로 뒤에 죽음 — 같은 명령을 다시 하기 전에는 열리지 않음"
  at=$(inode); die "KILL_AFTER=mv $db"; closed "죽은 뒤" restoring; want "바뀐 DB" "$([ "$(inode)" != "$at" ] && echo 예)" 예
  try_to_open restoring
  expect 1 restore --open; said "복원이 DB를 바꾸다 끊겼어요"; expect 1 restore --open --incomplete; closed "점검" restoring
  expect 0 restore "$backup"; closed "다시 한 뒤" done; expect 0 restore --open; opened "연 뒤"
  want "정상 사진 (확인한 채)" "$(photo outside "$KEEP_PHOTO")" 200; want "지운 계정" "$(q "SELECT count(*) FROM users WHERE id = '$LEAVE_ID'")" 0

  say "SSH가 끊겨도(HUP) 끝까지 감"
  "$H/bin/restore.sh" "$backup" > "$H/hup.log" 2>&1 & local pid=$!
  for _ in $(seq 40); do [ ! -e "$H/state/closed" ] || break; sleep 0.1; done; kill -HUP "$pid"; wait "$pid"; want "끝 코드" $? 0; closed "끝난 뒤" done
}

# 배포할 저장소: commit <이름> [마이그레이션 폴더]
commit() {
  compose_to "$H/work/deploy/compose.yaml" "$1" "$2"
  git -C "$H/work" add -A && git -C "$H/work" -c user.name=test -c user.email=test@example.invalid commit -qm "$1" --allow-empty
  git -C "$H/work" push -q origin HEAD:refs/heads/main 2>/dev/null
  printf '{"commit":"%s"}\n' "$(git -C "$H/work" rev-parse HEAD)" > "$H/versions/$1.json"
}
result() { field "$1" < "$H/state/last-attempt.json"; }
repository() {
  git init -q --bare "$H/origin.git"; git -C "$H/origin.git" symbolic-ref HEAD refs/heads/main
  git clone -q "$H/origin.git" "$H/work" 2>/dev/null; mkdir -p "$H/work/deploy" "$H/work/scripts"; cp -r "$ROOT/scripts/deploy" "$H/work/scripts/"
  # 마이그레이션은 되는데 새 버전도 앞 버전도 못 뜨는 것 — 켤 때 읽는 표의 이름이 바뀐다
  cp -rL "$ROOT/server/drizzle" "$H/drizzle-bad"
  python3 -I - "$H/drizzle-bad" <<'PY'
import json, sys
d = sys.argv[1]; path = f'{d}/meta/_journal.json'; journal = json.load(open(path)); last = journal['entries'][-1]
tag = f"{last['idx'] + 1:04d}_test"
open(f'{d}/{tag}.sql', 'w').write('ALTER TABLE `world_areas` RENAME TO `world_areas_moved`;')
journal['entries'].append({**last, 'idx': last['idx'] + 1, 'when': last['when'] + 1000, 'tag': tag}); json.dump(journal, open(path, 'w'))
PY
}

auto() {
  install_app "$1" a; repository; person KEEP; person LEAVE; person LATER
  commit one; expect 0 "$H/bin/deploy.sh"; want "배포" "$(result result)" succeeded; opened "배포 뒤"

  say "새 버전도 앞 버전도 안 뜸 → DB까지 스스로 되돌림 — 닫힌 채"
  printf '#!/bin/bash\ncurl -s -X DELETE -H "authorization: Bearer %s" "http://%s:8080/api/me"\n' "$LEAVE_TOKEN" "$(address app)" > "$H/on-build"; chmod 755 "$H/on-build"
  commit bad "$H/drizzle-bad"; expect 1 "$H/bin/deploy.sh"; rm "$H/on-build"
  want "배포" "$(result result)" rolled-back-with-db; closed "되돌린 뒤" done; want "안에서" "$(inside)" 200
  want "백업 뒤에 지운 계정" "$(q "SELECT count(*) FROM users WHERE id = '$LEAVE_ID'")" 0; want "정상 사진 (안에서)" "$(photo inside "$KEEP_PHOTO")" 200
  try_to_open done
  say "닫힌 동안: 타이머는 새 버전도 올리지 않고, --force는 앱만 바꾸고, 되돌리기도 열지 않음"
  local before; before=$(cat "$H/state/live-commit"); commit two; expect 0 "$H/bin/deploy.sh"; want "도는 버전" "$(cat "$H/state/live-commit")" "$before"
  expect 0 "$H/bin/deploy.sh" --force; want "배포" "$(result result)" succeeded; closed "--force 뒤" done; want "터널" "$(running tunnel)" 멈춤
  expect 0 "$H/bin/rollback.sh"; closed "되돌리기 뒤" done; want "터널" "$(running tunnel)" 멈춤
  expect 0 restore --open; opened "연 뒤"; expect 0 "$H/bin/backup.sh"

  say "스스로 하는 DB 되돌리기가 사진이 없어 멈춤 → 닫힌 채 → 사진을 찾아 이어 함"
  printf '#!/bin/bash\nmkdir -p "%s/found"; mv "%s/data/plaza-photos-gated/%s.jpg" "%s/found/"; find "%s/backups" -name "%s.jpg" -delete\n' "$H" "$H" "$LATER_PHOTO" "$H" "$H" "$LATER_PHOTO" > "$H/on-build"; chmod 755 "$H/on-build"
  expect 0 "$H/bin/deploy.sh" --force; opened "정상 배포"   # 앞에서 옮긴 사진은 아직 아무도 모른다
  commit bad2 "$H/drizzle-bad"; rm "$H/on-build"; expect 1 "$H/bin/deploy.sh"; want "배포" "$(result result)" failed-down; closed "멈춘 뒤" stopped
  want "안에서" "$(inside)" 안뜸; try_to_open_down stopped
  expect 1 restore --open; closed "점검" stopped
  expect 0 restore "$(cat "$H/state/pre-deploy-backup")" "$H/found"; closed "이어 한 뒤" done; expect 0 restore --open; opened "연 뒤"
  want "찾은 사진" "$(photo outside "$LATER_PHOTO")" 200; want "지운 계정" "$(q "SELECT count(*) FROM users WHERE id = '$LEAVE_ID'")" 0; expect 0 "$H/bin/backup.sh"
}
# 앱이 안 뜨는 채로
try_to_open_down() { dc up -d > /dev/null; closed "compose up" "$1"; dc restart > /dev/null; closed "compose restart" "$1"; expect 0 "$H/bin/deploy.sh"; closed "배포 타이머" "$1"; }

failed() {
  install_app "$1" f; repository; person KEEP; commit one; expect 0 "$H/bin/deploy.sh"; opened "배포 뒤"; want "새 서버의 첫 배포 뒤 정상 사진" "$(photo outside "$KEEP_PHOTO")" 200
  local at; at=$(inode)
  say "마이그레이션 없이 새 버전도 앞 버전도 안 뜸 — 앱이 나중에 저절로 떠도 닫힌 채"
  printf '#!/bin/bash\nchmod 000 "%s/data"\n' "$H" > "$H/on-up"; chmod 755 "$H/on-up"
  commit two; expect 1 "$H/bin/deploy.sh"; want "배포" "$(result result)" failed-down; closed "실패 뒤" failed
  rm "$H/on-up"; chmod 700 "$H/data"; for _ in $(seq 40); do [ "$(inside)" != 200 ] || break; sleep 1; done
  want "Docker가 저절로 다시 켠 앱" "$(inside)" 200; closed "저절로 뜬 뒤" failed; try_to_open failed
  expect 0 restore --open; opened "연 뒤"; want DB "$(inode)" "$at"; want "정상 사진" "$(photo outside "$KEEP_PHOTO")" 200

  say "되돌리기도 원래 버전도 안 뜸"
  expect 0 "$H/bin/deploy.sh" --force; opened "정상 배포"
  printf '#!/bin/bash\nchmod 000 "%s/data"\n' "$H" > "$H/on-up"; chmod 755 "$H/on-up"
  expect 1 "$H/bin/rollback.sh"; closed "실패 뒤" failed; rm "$H/on-up"; chmod 700 "$H/data"
  expect 0 restore --open; opened "연 뒤"

  say "DB가 없으면 닫힌 채로 앱도 켜지 않음"
  local backup; expect 0 "$H/bin/backup.sh"; backup=$(newest daily)
  dc stop app > /dev/null; mv "$H/data/haru-dungeon.sqlite" "$H/lost.sqlite"; rm -f "$H"/data/haru-dungeon.sqlite-*
  expect 1 restore "$backup"; closed "멈춘 뒤" stopped; want "앱" "$(running app)" 멈춤
  expect 1 "$H/bin/deploy.sh" --force; expect 1 "$H/bin/rollback.sh"; expect 1 restore --open; want "앱" "$(running app)" 멈춤; want "빈 DB" "$(ls "$H/data" | grep -c 'sqlite$')" 0
  expect 4 restore --incomplete "$backup"; expect 1 restore --open; expect 0 restore --open --incomplete; opened "확인한 뒤"
}

# ── 첫 전환 ── bin/에는 공개를 닫을 줄 모르는 앞 스크립트($POB_TEST_OLD)가, 컨테이너에는 앞 앱이 있다. 새 스크립트는 문서의 명령으로만 놓는다
before() {
  ROOT="$OLD" APP="$OLD/app" install_app "$1" "$2"; repository
  rm -rf "$H/work/scripts/deploy"; cp -r "$OLD/scripts/deploy" "$H/work/scripts/"; ROOT="$OLD" APP="$OLD/app" commit first
  git -C "$H/work" rev-parse HEAD > "$H/state/live-commit"; dc restart app > /dev/null; wait_app; person KEEP; person LEAVE; expect 0 "$H/bin/backup.sh"; expect 0 "$H/bin/deploy.sh"
  want "앞 스크립트로 시작" "$(cd "$H/bin" && grep -c POB_CAN_CLOSE lib.sh), $(same "$OLD")" "0, 같음"; opened "시작"; want "정상 사진" "$(photo outside "$KEEP_PHOTO")" 200
  cp -r "$APP" "$H/dead"; echo 'process.exit(1)' > "$H/dead/dist/index.js"; cp -r "$APP" "$H/stuck"; echo 'process.exit(1)' > "$H/stuck/dist/migrate.js"
  STARTED="$(facts)"
}
same() { diff -rq "$1/scripts/deploy" "$H/bin" > /dev/null && echo 같음 || echo 다름; }
# 사람·기록·글·사진 줄과 사진 파일의 내용. 전환이 어디서 멈추든 그대로여야 한다
facts() { q "SELECT id FROM users; SELECT id, raw_text FROM entries; SELECT id, title, body FROM plaza_posts; SELECT id, bytes FROM plaza_photos; SELECT id FROM feed_posts;" | sort | sha256sum; find "$H/data" -name '*.jpg' -exec sha256sum {} + | sed 's# .*/# #' | sort; }
kept() { want "자료 ($1)" "$([ "$(facts)" = "$STARTED" ] && echo 그대로)" 그대로; }
# main에 넣는다: merge <이름> [앱 폴더] [마이그레이션 폴더]. SHA에 그 커밋이 남는다
merge() { rm -rf "$H/work/scripts/deploy"; cp -r "$ROOT/scripts/deploy" "$H/work/scripts/"; APP="${2:-$APP}" commit "$1" "$3"; SHA=$(git -C "$H/work" rev-parse HEAD); }
# 문서 "첫 전환"의 N째 명령 묶음을 그대로 돌린다 (자리와 커밋만 바꿔서)
step() { bash -c "$(awk -v n="$1" '/^## /{on=($0=="## 첫 전환")} on&&/^```$/{p=0} on&&p{print} on&&/^```bash$/{i++; p=(i==n)}' "$ROOT/docs/OPERATIONS.md" | sed -E "s#/opt/pob#$H#g; s#<[^<>]*전체 SHA>#$SHA#g")"; }
# 닫혀 있는 동안 밖에서 계속 불러 본다. 무엇이든 답이 오면(502도) 닿은 것이다
watch() { : > "$H/watch"; ( while [ -e "$H/watch" ]; do curl -s -o /dev/null -w '%{http_code}\n' -m 2 "http://$PROJECT-tunnel-1:8090/api/health" >> "$H/watch.log"; sleep 0.2; done ) & }
unwatch() { rm -f "$H/watch"; sleep 0.5; want "닫힌 동안 밖에서 받은 답" "$(grep -vc '^000$' "$H/watch.log")" 0; want "불러 본 수가 20을 넘음" "$([ "$(wc -l < "$H/watch.log")" -gt 20 ] && echo 예)" 예; rm -f "$H/watch.log"; }
switch() { merge "$@"; tick; expect 0 step 1; said 같음; expect 0 step 2; said "공개를 닫았어요"; closed "바꾼 뒤" manual; want "새 스크립트" "$(same "$ROOT")" 같음; watch; }

first() {
  before "$1" 1; local at; at=$(inode)
  say "그냥 머지 — 앞 스크립트로는 올라가지 않고 아무것도 바뀌지 않음"
  merge one; expect 1 "$H/bin/deploy.sh"; want "배포" "$(result result) $(result failedStep)" "failed migrate"; opened "거절 뒤"; want DB "$(inode)" "$at"; kept "거절 뒤"
  want "마이그레이션" "$(q 'SELECT count(*) FROM __drizzle_migrations')" "$(ls "$OLD/app/drizzle" | grep -c 'sql$')"; want "정상 사진" "$(photo outside "$KEEP_PHOTO")" 200
  expect 0 "$H/bin/deploy.sh"; tick; expect 0 "$H/bin/backup.sh"; want "앞 백업의 사진" "$(ls "$(newest photos)" | wc -l)" 2; opened "타이머와 매일 백업 뒤"

  say "꺼내기: 모자라면 알아챔"
  expect 0 step 1; said 같음; want "아직" "$(same "$OLD")" 같음; opened "꺼낸 뒤"; truncate -s 900 "$H/bin.next/lib.sh"; expect 1 step 1; want "같다고 함" "$(grep -c '^같음' <<< "$OUT")" 0; rm -r "$H/bin.next"; expect 0 step 1; said 같음

  say "닫다가 죽음 — 닫았다는 말이 없고, 같은 명령을 다시 하면 닫힘"
  OUT=$(KILL_AT="docker stop" "$H/bin.next/restore.sh" --close 2>&1); want "죽음" $? 137; want "닫았다는 말" "$(grep -c '공개를 닫았어요' <<< "$OUT")" 0
  expect 0 "$H/bin.next/restore.sh" --close "첫 전환"; closed "다시" manual; expect 0 "$H/bin.next/restore.sh" --close 다른까닭; want "처음 까닭" "$(sed -n 3p "$H/state/closed")" "운영자가 닫음"; watch
  say "닫았고 스크립트는 아직 앞의 것 — 다시 켜지는 길과 앞 타이머·백업"
  try_to_open manual; merge early; expect 1 "$H/bin/deploy.sh"; want "배포" "$(result result)" failed; closed "앞 스크립트가 새 커밋을 받음" manual; want DB "$(inode)" "$at"; kept "닫힌 동안"
  say "바꾸다 끊김 — bin이 없음"
  mv -T "$H/bin" "$H/bin.before"; dc restart > /dev/null; closed "bin 없이 다시 켬" manual; mv -T "$H/bin.next" "$H/bin"; try_to_open manual; want "새 백업의 사진 (옛 자리에서)" "$(ls "$(newest photos)" | wc -l)" 2; kept "바꾼 뒤"; unwatch

  say "머지 전에 그만두기 — 앞 버전을 그대로 열고, 원래 스크립트로"
  expect 0 "$H/bin/restore.sh" --open; opened "그만둠"; want "정상 사진" "$(photo outside "$KEEP_PHOTO")" 200; want DB "$(inode)" "$at"; kept "그만둔 뒤"
  mv -T "$H/bin" "$H/bin.next" && mv -T "$H/bin.before" "$H/bin"; want "원래 스크립트" "$(same "$OLD")" 같음; expect 0 "$H/bin/deploy.sh"; tick; expect 0 "$H/bin/backup.sh"; opened "원래대로"; rm -r "$H/bin.next"

  say "처음부터 끝까지"
  switch two; expect 0 "$H/bin/deploy.sh"; want "타이머는 올리지 않음" "$(cat "$H/state/live-commit")" "$(git -C "$H/work" rev-list --max-parents=0 HEAD)"
  local b; b=$(newest daily); expect 0 step 3; said "적어 둔 버전임 ($SHA)"; said "열 수 있어요"; want "배포" "$(result result)" succeeded; closed "올린 뒤" manual; try_to_open manual; kept "올린 뒤"; want "새 백업" "$([[ "$(newest daily)" > "$b" ]] && echo 예)" 예
  want "사진 (확인 전)" "$(photo inside "$KEEP_PHOTO")" 404; api "$ADMIN" POST "/admin/plaza/photos/$KEEP_PHOTO/approve" > /dev/null; api "$LEAVE_TOKEN" DELETE /me > /dev/null; unwatch
  expect 0 step 4; opened "연 뒤"; want "확인한 사진" "$(photo outside "$KEEP_PHOTO")" 200; want "확인하지 않은 사진" "$(photo outside "$LEAVE_PHOTO")" 404
  want "연 때의 백업: 확인한 사진, 지운 계정" "$(gunzip -c "$(newest daily)" > "$H/seen.sqlite"; sqlite3 "$H/seen.sqlite" "SELECT (SELECT count(*) FROM plaza_photos WHERE review = 'approved'), (SELECT count(*) FROM users WHERE id = '$LEAVE_ID')")" "1|0"
  want "남긴 원래 스크립트" "$(diff -rq "$OLD/scripts/deploy" "$H/bin.before" > /dev/null && echo 같음)" 같음

  say "revert를 머지해 앞 버전을 다시 올려도 스크립트는 그대로 — 닫고 여는 길이 남음"
  expect 0 "$H/bin/restore.sh" --close 되돌림; rm -rf "$H/work/scripts/deploy"; cp -r "$OLD/scripts/deploy" "$H/work/scripts/"; ROOT="$OLD" APP="$OLD/app" commit revert
  expect 0 "$H/bin/deploy.sh" --force; want "배포" "$(result result)" succeeded; closed "되돌린 뒤" manual; want "새 스크립트" "$(same "$ROOT")" 같음; expect 0 "$H/bin/restore.sh" --open; opened "되돌리고 연 뒤"; want "사진" "$(photo outside "$KEEP_PHOTO")" 404
  want "백업의 사진" "$(ls "$(newest photos)" | wc -l)" 1
}

firstfail() {
  before "$1" 2; local at; at=$(inode)
  say "마이그레이션이 시작하지 못함 → 닫힌 채 앞 버전"
  switch stuck "$H/stuck"; expect 0 step 3; said '"failed"'; want "배포" "$(result result) $(result failedStep)" "failed migrate"; closed "실패 뒤" manual; want "안에서" "$(photo inside "$KEEP_PHOTO")" 200; want DB "$(inode)" "$at"; kept "실패 뒤"; try_to_open manual
  say "새 버전만 안 뜸 → 닫힌 채 앞 버전"
  merge dead "$H/dead"; expect 0 step 3; said '"rolled-back"'; want "배포" "$(result result)" rolled-back; closed "실패 뒤" manual; want "안에서" "$(inside)" 200; want DB "$(inode)" "$at"; kept "실패 뒤"; try_to_open manual; want "백업의 사진 (옮긴 자리에서)" "$(ls "$(newest photos)" | wc -l)" 2; unwatch
  say "앞 버전으로 열기 → 사진은 막힌 채 → 다시 닫고 고친 커밋"
  expect 0 step 4; opened "앞 버전으로"; want "사진" "$(photo outside "$KEEP_PHOTO")" 404; expect 0 "$H/bin/restore.sh" --close "첫 전환"; watch; merge good
  local when; for when in "KILL_AT=docker run" "KILL_AT=docker up" "KILL_AFTER=mv $H/state/compose.yaml" "KILL_AT=mv $H/bin/" "KILL_AFTER=mv $H/bin/"; do
    say "올리다 죽음 — $(sed "s#$H/##" <<< "$when")"
    OUT=$(env "$when" "$H/bin/deploy.sh" --force --ref "$SHA" 2>&1); want "죽음" $? 137; closed "죽은 뒤" manual; want "온전한 새 스크립트" "$(same "$ROOT")" 같음; dc restart > /dev/null; expect 0 "$H/bin/deploy.sh"; closed "다시 켜고 타이머" manual; wait_app; kept "죽은 뒤"
    case "$when" in *compose.yaml) expect 1 step 4; said "앱이 안 떠요"; closed "적어 둔 버전과 다르면" manual ;; esac
  done
  expect 0 step 3; want "배포" "$(result result)" succeeded; want "남은 것" "$(ls -d "$H/bin.new" 2>/dev/null)" ""; kept "올린 뒤"; api "$ADMIN" POST "/admin/plaza/photos/$KEEP_PHOTO/approve" > /dev/null; unwatch
  expect 0 step 4; opened "연 뒤"; want "정상 사진" "$(photo outside "$KEEP_PHOTO")" 200
}

firstdown() {
  before "$1" 3
  say "이번 마이그레이션 때문에 새 버전도 앞 버전도 안 뜸 → 새 스크립트가 DB까지 되돌림 — 닫힌 채"
  switch bad "" "$H/drizzle-bad"; expect 0 step 3; want "배포" "$(result result)" rolled-back-with-db; closed "실패 뒤" done; want "안에서" "$(inside)" 200; kept "실패 뒤"; want "닫은 까닭이 복원" "$(sed -n 3p "$H/state/closed" | grep -c '^복원 ')" 1
  want "배포 전·되돌리기 전 백업" "$(ls "$H/backups/pre-deploy" | wc -l), $(ls "$H/backups/pre-restore" | grep -c gz)" "1, 1"; try_to_open done
  say "아무것도 안 뜸 → 까닭이 풀려 앱이 저절로 떠도 닫힌 채"
  printf '#!/bin/bash\nchmod 000 "%s/data"\n' "$H" > "$H/on-up"; chmod 755 "$H/on-up"; merge good
  expect 0 step 3; want "배포" "$(result result)" failed-down; closed "실패 뒤" stopped; rm "$H/on-up"; chmod 700 "$H/data"; for _ in $(seq 40); do [ "$(inside)" != 200 ] || break; sleep 1; done
  want "저절로 뜬 앱" "$(inside)" 200; closed "저절로 뜬 뒤" stopped; kept "저절로 뜬 뒤"; try_to_open stopped; unwatch
  say "고친 커밋으로 이어 해서 엶"
  expect 0 step 3; want "배포" "$(result result)" succeeded; kept "올린 뒤"; api "$ADMIN" POST "/admin/plaza/photos/$KEEP_PHOTO/approve" > /dev/null; expect 0 step 4; opened "연 뒤"; want "정상 사진" "$(photo outside "$KEEP_PHOTO")" 200; want "새 스크립트" "$(same "$ROOT")" 같음
}

# 닫기만 하고 스크립트는 못 바꾼 채 앞 스크립트가 배포를 끝까지 한 때. 새 버전의 거절도 없다고 친다(표시를 손으로 넣음)
firstold() {
  before "$1" 4; merge bad "" "$H/drizzle-bad"; expect 0 step 1; said 같음; expect 0 "$H/bin.next/restore.sh" --close "첫 전환"; closed "닫은 뒤" manual; watch
  say "앞 스크립트가 배포하다 새 버전도 앞 버전도 안 뜸 → 앞 restore.sh가 DB까지 되돌림"
  POB_CAN_CLOSE=1 expect 1 "$H/bin/deploy.sh"; want "앞 스크립트" "$(same "$OLD")" 같음; want "배포" "$(result result)" rolled-back-with-db; want "되돌린 것" "$(grep -c '복원 끝 — 앱이 떴어요' "$(find "$H/logs/deploy" -name '*.log' | sort | tail -n 1)")" 1
  closed "되돌린 뒤" manual; want "안에서" "$(inside)" 200; kept "되돌린 뒤"; try_to_open manual
  say "스크립트를 마저 바꾸고, 점검한 뒤 따로 엶"
  mv -T "$H/bin" "$H/bin.before"; mv -T "$H/bin.next" "$H/bin"; try_to_open manual; expect 0 "$H/bin/restore.sh" --check; said "열 수 있어요"; closed "점검 뒤" manual; kept "점검 뒤"; both_marks "$(newest photos)"; unwatch
  expect 0 step 4; opened "연 뒤"; kept "연 뒤"
}

# 앱도 Docker도 없는 운영 폴더: 스크립트와 DB, 사진 두 장
bare() {
  H="$1"; export POB_HOME="$H"; mkdir -p "$H"/{bin,data,shim}; chmod 711 "$H"; install -m 755 "$ROOT"/scripts/deploy/*.sh "$H/bin/"
  printf 'APP_UID=1000\nCOMPOSE_PROJECT=pobtest%sb\n' $$ > "$H/deploy.env"
  chown 1000:1000 "$H/data"; dir="$H/data/plaza-photos-gated"; old="$H/data/plaza-photos"; q() { setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp sqlite3 "$H/data/haru-dungeon.sqlite" "$1"; }
  q "CREATE TABLE plaza_photos (id, mime, bytes); INSERT INTO plaza_photos VALUES ('a', 'image/jpeg', 5), ('b', 'image/png', 6);"
  mkdir "$dir"; printf first > "$dir/a.jpg"; printf second > "$dir/b.png"; ln -s closed-by-photo-review "$old"; touch -d '3 days ago' "$dir"/*; chown -R 1000:1000 "$dir"
}
# 지금(CLOCK, UTC)과 배포 타이머의 상태($H/timer: active·paused)를 흉내 낸다. 진짜 시계는 $real에 남는다
set_clock() {
  real=$(command -v date)
  cat > "$H/shim/date" <<SH
#!/bin/bash
[ "\$1" = -u ] || exec $real "\$@"
case "\$2 \$3" in "-d -"*) exec $real -u -d "\$CLOCK UTC \$3" "\${@:4}" ;; +*) exec $real -u -d "\$CLOCK UTC" "\${@:2}" ;; esac
exec $real "\$@"
SH
  printf '#!/bin/bash\ncase "$1" in stop) echo paused > %s/timer ;; is-active) grep -q active %s/timer ;; esac\n' "$H" "$H" > "$H/shim/systemctl"; chmod 755 "$H"/shim/*; export PATH="$H/shim:$PATH" CLOCK
}
# 매일 백업: 사진이 모자라면 앞의 정상 백업과 표시가 그대로다
backup() {
  local dir old; bare "$1"
  expect 0 "$H/bin/backup.sh"; both_marks "$(newest photos)"
  local good; good=$(pairs); want "사본" "$(find "$H/backups/photos" -type f | wc -l)" 2
  refuse() { tick; expect 1 "$H/bin/backup.sh"; want "앞의 DB·사진·두 표식 ($1)" "$([ "$(pairs)" = "$good" ] && echo 그대로)" 그대로; want "모으던 것" "$(find "$H/backups/tmp" -mindepth 1 | wc -l)" 0; }
  say "모자란 사진"
  mv "$dir/b.png" "$H/b.png"; refuse 없음
  rm "$old"; mkdir "$old"; cp "$H/b.png" "$old/b.png"; refuse "옛 자리에만 있음"; rm -r "$old"; ln -s closed-by-photo-review "$old"
  printf seco > "$dir/b.png"; refuse "크기가 다름"; rm "$dir/b.png"
  ln -s "$H/b.png" "$dir/b.png"; refuse "링크"; rm "$dir/b.png"; mkdir "$dir/b.png"; refuse "폴더"; rmdir "$dir/b.png"
  mv "$dir" "$dir.away"; refuse "사진 폴더가 없음"; mv "$dir.away" "$dir"; mv "$H/b.png" "$dir/b.png"
  rm "$old"; mkdir "$old"; tick; expect 0 "$H/bin/backup.sh"; both_marks "$(newest photos)"; want "옛 자리가 다시 생겨도 옮긴 자리를" "$(ls "$(newest photos)" | wc -l)" 2; rmdir "$old"; ln -s closed-by-photo-review "$old"; good=$(pairs)
  say "복사 실패와 이상한 줄"
  printf '#!/bin/bash\n%s "$@"; exit 23\n' "$(command -v rsync)" > "$H/shim/rsync"; chmod 755 "$H/shim/rsync"; PATH="$H/shim:$PATH" refuse "복사가 실패로 끝남"
  q "INSERT INTO plaza_photos VALUES ('../photos/a', 'image/jpeg', 5);"; refuse "폴더 밖을 거쳐 가리키는 번호"; q "DELETE FROM plaza_photos WHERE id = '../photos/a';"
  q "INSERT INTO plaza_photos VALUES ('c', 'image/gif', 5);"; cp "$dir/a.jpg" "$dir/c.jpg"; refuse "모르는 종류"; q "DELETE FROM plaza_photos WHERE id = 'c';"; rm "$dir/c.jpg"
  say "모으는 사이 타이머가 치우려 해도(사진의 mtime은 사흘 전) 다 놓일 때까지 기다린다"
  printf '#!/bin/bash\n%s "$@" || exit; ( bash -c ". %s/bin/lib.sh; drop_old_backups"; echo $? $(ls %s/backups/photos | wc -l) > %s/dropped ) 8>&- > /dev/null 2>&1 & sleep 1\n[ ! -e %s/dropped ]\n' "$(command -v rsync)" "$H" "$H" "$H" "$H" > "$H/shim/rsync"
  tick; PATH="$H/shim:$PATH" expect 0 "$H/bin/backup.sh"; for _ in $(seq 30); do [ ! -s "$H/dropped" ] || break; sleep 0.2; done; want "기다렸다 치움 (끝 코드, 그때 사진 폴더)" "$(cat "$H/dropped")" "0 3"; want "사본 (DB, 사진 폴더)" "$(find "$H/backups/daily" -type f | wc -l), $(find "$H/backups/photos" -mindepth 1 -maxdepth 1 | wc -l)" "3, 3"
  want "바뀌지 않은 사진은 하드링크" "$(find "$H/backups/photos" -name b.png -printf '%i\n' | sort -u | wc -l)" 1; both_marks "$(newest photos)"
  say "기한(13일 23시간)의 앞뒤 1분 — 더 새 배포 전 DB가 있고 새 사본은 복사에 실패"
  rm -r "$H"/backups/photos/* "$H"/backups/daily/*; tick; expect 0 "$H/bin/backup.sh"; printf '#!/bin/bash\n%s "$@"; exit 23\n' "$(command -v rsync)" > "$H/shim/rsync"
  q "INSERT INTO plaza_photos VALUES ('d', 'image/jpeg', 5);"; bash -c ". $H/bin/lib.sh; snapshot_db pre-deploy next" > /dev/null
  local age pair; for age in 20099 20101; do
    pair=$(age $age); good=$(pairs); bash -c ". $H/bin/lib.sh; drop_old_backups"; want "$age분: 치운 뒤 쌍과 두 표식" "$([ "$(pairs)" = "$good" ] && echo 그대로)" 그대로
    PATH="$H/shim:$PATH" refuse "$age분, 복사 실패"; whole "$pair"
  done
  say "남길 쌍을 고르지 못하면 아무것도 지우지 않고, 매일 백업도 실패로 알린다"
  printf '#!/bin/bash\n[ "${3}" != latest ] || exit 1\nexec %s "$@"\n' "$(command -v python3)" > "$H/shim/python3"; chmod 755 "$H/shim/python3"
  PATH="$H/shim:$PATH" refuse "고르지 못함"; said "묵은 백업을 치우지 못함"; rm "$H/shim/python3"
  say "표식이 가리키는 쌍이 깨졌거나 표식이 없으면 남은 것에서 맞는 쌍을 찾아 남긴다"
  local lost="$H/backups/photos/20260101-000000"; mkdir "$lost"; cp "$(newest daily)" "$H/backups/daily/haru-20260101-000000.sqlite.gz"; echo 20260101-000000 > "$H/backups/last-photo-pair"; echo '{}' > "$H/state/last-backup.json"
  bash -c ". $H/bin/lib.sh; drop_old_backups"; whole "$pair"; want "깨진 쌍" "$(ls -d "$lost" "$H/backups/daily/haru-20260101-000000.sqlite.gz" 2>/dev/null)" ""
  say "맞는 쌍이 없으면 가장 새 사진 폴더를 남긴다. 가장 새 DB도 기한이 지났어도 남는다"
  mv "$(newest pre-deploy)" "$H/backups/pre-deploy/haru-$(date -u -d '-20100 minutes -30 seconds' +%Y%m%d-%H%M%S)-next.sqlite.gz"
  rm "$H/backups/photos/$pair/a.jpg"; mkdir "$lost"; bash -c ". $H/bin/lib.sh; drop_old_backups"; want "사진 폴더" "$(ls "$H/backups/photos")" "$pair"; want "매일 DB, 배포 전 DB" "$(ls "$H/backups/daily" | wc -l), $(ls "$H/backups/pre-deploy" | wc -l)" "0, 1"
  say "다음에 백업이 되면 새 쌍으로"
  q "DELETE FROM plaza_photos WHERE id = 'd';"; expect 0 "$H/bin/backup.sh"; both_marks "$(newest photos)"; bash -c ". $H/bin/lib.sh; drop_old_backups"; want "사진 폴더" "$(ls "$H/backups/photos")" "$(cat "$H/backups/last-photo-pair")"
  say "사진 표가 없는 옛 DB"
  q "DROP TABLE plaza_photos;"; tick; expect 0 "$H/bin/backup.sh"
  say "사진 폴더가 아직 없는 서버 — 사진이 없으면 빈 폴더와 한 쌍"
  rm -r "$dir" "$old"; tick; expect 0 "$H/bin/backup.sh"; both_marks "$(newest photos)"; want "빈 폴더" "$(ls "$(newest photos)" | wc -l)" 0
}

# ── 마지막 정상 쌍 ── 매일 백업의 DB와 사진, 그것을 가리키는 두 표식
pairs() { ( cd "$H" && find backups/daily backups/photos backups/last-photo-pair state/last-backup.json -printf '%p %i %s %T@\n' | sort | sha256sum; find backups/photos backups/daily -type f -exec sha256sum {} + | sort ) 2>/dev/null; }
both_marks() { local at="${1##*/}"; want "두 표식이 가리키는 쌍" "$(cat "$H/backups/last-photo-pair"), $(grep -c "\"db\":\"$H/backups/daily/haru-$at.sqlite.gz\",\"photos\":\"$H/backups/photos/$at\"" "$H/state/last-backup.json")" "$at, 1"; }
whole() { want "쌍 $1" "$(bash -c ". $H/bin/lib.sh; photo_snapshot verify $H/backups/daily/haru-$1.sqlite.gz $H/backups/photos/$1" && echo 온전)" 온전; }
# 마지막 쌍을 몇 분 전에 뜬 것으로 바꾼다 (이름의 때와 두 표식). 새 이름을 찍는다
age() {
  local was new; was=$(cat "$H/backups/last-photo-pair"); new=$(date -u -d "-$1 minutes" +%Y%m%d-%H%M%S)
  mv "$H/backups/daily/haru-$was.sqlite.gz" "$H/backups/daily/haru-$new.sqlite.gz"; mv "$H/backups/photos/$was" "$H/backups/photos/$new"
  sed -i "s/$was/$new/g" "$H/state/last-backup.json" "$H/backups/last-photo-pair"; echo "$new"
}
# 매일 백업이 보름 내리 실패했고 더 새 배포 전 DB가 있다. 남은 것은 마지막 정상 쌍뿐이다
expired() {
  install_app "$1" e; repository; person KEEP; person LEAVE; commit one; expect 0 "$H/bin/deploy.sh"; expect 0 "$H/bin/backup.sh"
  local pair good; pair=$(age 21600); person LATER; commit two; expect 0 "$H/bin/deploy.sh"; good=$(pairs)
  want "더 새 배포 전 DB" "$([[ "$(newest pre-deploy)" > "$H/backups/pre-deploy/haru-$pair" ]] && echo 예)" 예
  same_pairs() { want "쌍과 두 표식 ($1)" "$([ "$(pairs)" = "$good" ] && echo 그대로)" 그대로; }
  say "타이머가 도는 서버: 치운 바로 뒤에, 그리고 한 장만 옮기고 실패한 매일 백업 뒤에"
  printf '#!/bin/bash\nexit 0\n' > "$H/shim/systemctl"; printf '#!/bin/bash\n%s "$@"; rm "${!#}/%s.jpg"; exit 23\n' "$(command -v rsync)" "$KEEP_PHOTO" > "$H/shim/rsync"; chmod 755 "$H/shim/systemctl" "$H/shim/rsync"
  expect 0 "$H/bin/deploy.sh"; same_pairs "배포 타이머 뒤"; expect 1 "$H/bin/backup.sh"; said "사진 백업 실패"; same_pairs "한 장만 옮긴 뒤"
  say "타이머를 멈춘 서버: 매일 백업만"
  printf '#!/bin/bash\nexit 3\n' > "$H/shim/systemctl"; expect 1 "$H/bin/backup.sh"; same_pairs "한 장만 옮긴 뒤"; rm "$H/shim/systemctl"
  printf '#!/bin/bash\nkill -9 $PPID\n' > "$H/shim/rsync"; expect 137 "$H/bin/backup.sh"; same_pairs "옮기다 죽은 뒤"; rm "$H/shim/rsync"
  mv "$H/data/plaza-photos-gated/$LATER_PHOTO.jpg" "$H/later.jpg"; expect 1 "$H/bin/backup.sh"; said "불일치"; same_pairs "사진이 모자란 뒤"; both_marks "$pair"; mv "$H/later.jpg" "$H/data/plaza-photos-gated/$LATER_PHOTO.jpg"
  say "그 쌍으로 복원 — 그 뒤에 지운 계정은 돌아오지 않음"
  api "$LEAVE_TOKEN" DELETE /me > /dev/null; expect 0 restore "$H/backups/daily/haru-$pair.sqlite.gz" "$H/backups/photos/$pair"; closed "복원 뒤" done; want "지운 계정" "$(q "SELECT count(*) FROM users WHERE id = '$LEAVE_ID'")" 0
  want "정상 사진 (안에서)" "$(photo inside "$KEEP_PHOTO")" 200; same_pairs "복원 뒤"; want "복원 전 DB" "$(gunzip -t "$(find "$H/backups/pre-restore" -name '*.gz')" && echo 온전)" 온전
  say "다음 백업이 되면 표식이 새 쌍으로 옮겨 가고 그때 옛 쌍을 치움"
  expect 0 restore --check; said "DB 무결성"; said "가리키는 줄이 없는 줄 0"; closed "점검 뒤" done; both_marks "$(newest photos)"; whole "$pair"
  say "이 쌍 뒤에 올린 사진: 줄이 없으니 아무에게도 안 보이고, 앱이 치우기 전(한 시간)까지만 파일과 새 사본에 남음"
  want "그 사진 (안에서)" "$(photo inside "$LATER_PHOTO")" 404; want "새 사본의 사진" "$(ls "$(newest photos)" | sort | xargs)" "$(printf '%s.jpg\n' "$KEEP_PHOTO" "$LATER_PHOTO" | sort | xargs)"
  touch -d '2 hours ago' "$H/data/plaza-photos-gated/$LATER_PHOTO.jpg"; expect 0 restore --open; opened "연 뒤"; want "다음 사본의 사진" "$(ls "$(newest photos)")" "$KEEP_PHOTO.jpg"; want "그 사진 (밖에서)" "$(photo outside "$LATER_PHOTO")" 404
  expect 0 "$H/bin/deploy.sh"; want "옛 쌍" "$(find "$H/backups" -name "*$pair*")" ""; whole "$(cat "$H/backups/last-photo-pair")"; want "정상 사진" "$(photo outside "$KEEP_PHOTO")" 200
  say "새 쌍을 놓다가 죽음 — 어디서 죽어도 표식이 가리키는 쌍은 온전하고, 다음 백업이 됨"
  local when; for when in daily/ photos/ last-photo-pair; do
    tick; OUT=$(KILL_AFTER="mv $H/backups/$when" "$H/bin/backup.sh" 2>&1); want "죽음 ($when)" $? 137; whole "$(cat "$H/backups/last-photo-pair")"; expect 0 "$H/bin/deploy.sh"; whole "$(cat "$H/backups/last-photo-pair")"; tick; expect 0 "$H/bin/backup.sh"; both_marks "$(newest photos)"
  done
  say "맞는 쌍이 하나도 없음 — notes와 빈 폴더가 섞여도 남은 사진은 지우지 않지만, 그것으로는 복원도 공개도 되지 않음"
  person MORE; tick; expect 0 "$H/bin/backup.sh"; pair=$(age 21600); find "$H"/backups/{daily,photos,pre-deploy} -mindepth 1 -maxdepth 1 ! -name "*$pair*" -exec rm -r {} +
  local kept="$H/backups/photos/$pair" live="$H/data/plaza-photos-gated"; rm "$kept/$MORE_PHOTO.jpg"; mv "$live/$MORE_PHOTO.jpg" "$H/more.jpg"; mkdir "$H/backups/photos/notes" "$H/backups/photos/$(date -u -d '-21000 minutes' +%Y%m%d-%H%M%S)"
  expect 0 "$H/bin/deploy.sh"; want "사진 폴더" "$(ls "$H/backups/photos" | xargs)" "$pair notes"; want "남은 사진" "$(cmp "$kept/$KEEP_PHOTO.jpg" "$live/$KEEP_PHOTO.jpg" && echo 그대로)" 그대로; expect 1 "$H/bin/backup.sh"
  good=$(inode); for when in "$H/backups/daily/haru-$pair.sqlite.gz $kept" --check --open; do expect 1 restore $when; closed "${when##*/}" stopped; want DB "$(inode)" "$good"; done; want "남은 사진" "$(ls "$kept")" "$KEEP_PHOTO.jpg"
  mv "$H/more.jpg" "$live/$MORE_PHOTO.jpg"; expect 0 restore --check; closed "사진을 찾은 뒤" stopped; both_marks "$(cat "$H/backups/last-photo-pair")"; expect 0 restore --open; opened "사진을 찾은 뒤"
  pair=$(cat "$H/backups/last-photo-pair"); whole "$pair"; expect 0 "$H/bin/deploy.sh"; want "옛 폴더" "$([ -e "$kept" ] && echo 있음)" ""; want "가장 새 폴더" "$(ls -d "$H/backups/photos/$pair" "$H/backups/photos/notes" | wc -l)" 2
}

# 배포 타이머를 멈춘 서버의 보관 기한. 그동안 치우기는 하루 한 번(04:10 KST = 19:10 UTC)이라, 다음 번 전에 14일이 찰 매일 사본은 이번에 치워야 한다.
# 시계(CLOCK, UTC)와 타이머 상태만 흉내 내고 치우기와 백업은 진짜다
paused() {
  local dir old day age most least before s real; bare "$1"; expect 0 "$H/bin/backup.sh"
  cp "$(newest daily)" "$H/seed.gz"; cp -a "$(newest photos)" "$H/seed"
  set_clock
  put() { for s; do ln "$H/seed.gz" "$H/backups/daily/haru-$s.sqlite.gz"; cp -al "$H/seed" "$H/backups/photos/$s"; done; echo "$s" > "$H/backups/last-photo-pair"; printf '{"at":"","db":"%s","photos":"%s"}\n' "$H/backups/daily/haru-$s.sqlite.gz" "$H/backups/photos/$s" > "$H/state/last-backup.json"; }
  left() { local d p; d=$(ls "$H/backups/daily" | sed -n 's/^haru-\(.*\)\.sqlite\.gz$/\1/p' | xargs); p=$(ls "$H/backups/photos" | xargs); [ "$d" = "$p" ] && echo "$d" || echo "짝이 다름 — DB $d / 사진 $p"; }
  clean() { echo "$1" > "$H/timer"; CLOCK="$2"; expect 0 bash -c ". $H/bin/lib.sh; drop_old_backups"; want "남은 쌍 ($1, $2)" "$(left)" "$3"; }
  # KST로 2일 05:09:59·05:10:00·05:10:01·18:00, 3일 04:09:59 / 3일 04:10:00·04:10:01·05:10:00 / 새 정상 쌍
  local a=20261201-200959 soon="20261201-201000 20261201-201001 20261202-090000 20261202-190959" keep="20261202-191000 20261202-191001 20261202-201000 20261214-191000"
  again() { rm -rf "$H"/backups/*/*; put $a $soon $keep; }
  say "멈춘 동안 04:10의 앞뒤 1초 — 다음 04:10 전에 14일이 차는 것은 이번에, 딱 그때 차는 것은 다음에"
  again; clean paused "2026-12-15 19:09:59" "$a $soon $keep"; clean paused "2026-12-15 19:10:00" "$keep"; clean paused "2026-12-16 19:10:00" 20261214-191000
  again; clean paused "2026-12-15 19:10:01" "$keep"
  say "도는 동안은 전과 같음 — 13일 23시간을 넘긴 것만"
  again; clean active "2026-12-15 19:10:00" "$soon $keep"; clean active "2026-12-15 19:13:00" "20261202-090000 20261202-190959 $keep"
  say "멈춘 바로 뒤 — 문서 \"되돌리기\"의 멈추는 명령을 그대로"
  again; clean active "2026-12-15 19:10:00" "$soon $keep"
  before=$(grep -o "systemctl stop pob-deploy.timer && POB_HOME=[^\`]*" "$ROOT/docs/OPERATIONS.md" | sed "s#/opt/pob#$H#g"); expect 0 bash -c "$before"; want "타이머" "$(cat "$H/timer")" paused; want "남은 쌍" "$(left)" "$keep"
  say "다시 켠 뒤 — 13일 23시간을 넘길 때까지 그대로"
  clean active "2026-12-16 03:00:00" "$keep"; clean active "2026-12-16 18:10:00" "$keep"; clean active "2026-12-16 18:13:00" "20261202-201000 20261214-191000"
  say "스무 날 멈춰 두고 아무 때나 뜸 — 04:10에 제때 돌면 14일을 넘긴 것이 없고, 13일이 안 된 것은 지우지 않음"
  rm -rf "$H"/backups/*/*; echo paused > "$H/timer"; most=0 least=99999999
  for day in $(seq 0 34); do
    CLOCK=$($real -u -d "2026-11-01 19:10:00 UTC $day days" '+%Y-%m-%d %H:%M:%S'); before=$(left)
    for s in $before; do age=$(( $($real -u -d "$CLOCK UTC" +%s) - $($real -u -d "${s:0:8} ${s:9:2}:${s:11:2}:${s:13:2} UTC" +%s) )); [ $age -le $most ] || most=$age; done
    bash -c ". $H/bin/lib.sh; drop_old_backups" || want "치우기 ($CLOCK)" 1 0
    for s in $before; do [ -e "$H/backups/photos/$s" ] || { age=$(( $($real -u -d "$CLOCK UTC" +%s) - $($real -u -d "${s:0:8} ${s:9:2}:${s:11:2}:${s:13:2} UTC" +%s) )); [ $age -ge $least ] || least=$age; }; done
    [ "$day" -gt 20 ] || put $($real -u -d "$CLOCK UTC 2 seconds" +%Y%m%d-%H%M%S) $($real -u -d "$CLOCK UTC 1 hour" +%Y%m%d-%H%M%S) $($real -u -d "$CLOCK UTC 14 hours" +%Y%m%d-%H%M%S) $($real -u -d "$CLOCK UTC 86399 seconds" +%Y%m%d-%H%M%S)
  done
  want "가장 오래 남은 것 (초)" "$most" 1209598; want "가장 일찍 지운 것 (초)" "$least" 1123201; want "마지막 쌍" "$(left)" "$(cat "$H/backups/last-photo-pair")"
  say "하나뿐인 정상 쌍 — 백업이 내리 복사하다 실패해도 두 표식까지 그대로, 새 쌍이 생긴 다음 치우기에서 지움"
  rm -rf "$H"/backups/*/*; put 20261202-090000; ln "$H/seed.gz" "$H/backups/pre-deploy/haru-20261214-191000-next.sqlite.gz"; before=$(pairs)
  printf '#!/bin/bash\n%s "$@"; rm "${!#}/b.png"; exit 23\n' "$(command -v rsync)" > "$H/shim/rsync"; chmod 755 "$H/shim/rsync"
  for day in 15 16 17; do CLOCK="2026-12-$day 19:10:00"; expect 1 "$H/bin/backup.sh"; said "사진 백업 실패"; want "쌍과 두 표식 (12월 $day일)" "$([ "$(pairs)" = "$before" ] && echo 그대로)" 그대로; whole 20261202-090000; done
  rm "$H/shim/rsync"; CLOCK="2026-12-18 19:10:00"; expect 0 "$H/bin/backup.sh"; both_marks 20261218-191000; want "치우기가 먼저라 옛 쌍은 아직" "$(left)" "20261202-090000 20261218-191000"
  before=$(sed -n 's/^3\. `\(POB_HOME=[^`]*\)`.*/\1/p' "$ROOT/docs/OPERATIONS.md" | sed "s#/opt/pob#$H#g"); expect 0 bash -c "$before"; said 치움; want "문서 \"백업이 내리 안 될 때\"의 치우기 뒤" "$(left)" 20261218-191000
  clean paused "2026-12-19 19:10:00" 20261218-191000; want "더 새 배포 전 DB" "$(ls "$H/backups/pre-deploy")" haru-20261214-191000-next.sqlite.gz
  say "배포·복원 직전 백업(멈춘 동안 12일 23시간)과 이름이 다른 것은 전과 같음"
  rest() { ls "$H"/backups/{pre-deploy,pre-restore,daily,photos} | grep '20.*1000\|0959\|0000\|notes' | grep -v ':$' | sort | xargs; }
  rm -rf "$H"/backups/*/*; put 20261214-191000; touch "$H"/backups/pre-deploy/haru-20261202-20{0959,1000}-x.sqlite.gz "$H"/backups/pre-restore/broken-20261202-20{0959,1000}.sqlite "$H/backups/daily/haru-20261202-090000.sqlite"; mkdir "$H/backups/photos/notes"; before=$(rest)
  echo active > "$H/timer"; CLOCK="2026-12-15 19:10:00"; expect 0 bash -c ". $H/bin/lib.sh; drop_old_backups"; want "도는 동안" "$([ "$(rest)" = "$before" ] && echo 그대로)" 그대로
  echo paused > "$H/timer"; expect 0 bash -c ". $H/bin/lib.sh; drop_old_backups"; want "멈춘 동안" "$(rest)" "$(xargs -n 1 <<< "$before" | grep -v 200959 | xargs)"
  say "치우기가 셈하는 때와 타이머가 도는 때가 같음"
  want "install.sh" "$(sed -n 's/^OnCalendar=//p' "$H/bin/install.sh")" "*-*-* 04:10:00 Asia/Seoul"
}

# 맞는 쌍이 하나도 없다: DB에는 사진이 두 장(a.jpg, b.png)인데 백업에는 a.jpg만 남았다. 치우기는 그 사진을 남기되 정상 백업으로 치지 않는다
partial() {
  local dir old real raw mode; bare "$1"; expect 0 "$H/bin/backup.sh"; cp "$(newest daily)" "$H/seed.gz"; set_clock
  local a=20261202-090000 newer=20261203-090000 b="$H/backups"
  # 두 표식이 모자란 쌍을 가리키는 채로 시작한다. 남은 인자는 backups/photos에서 할 일
  setup() {
    rm -rf "$b"/{daily,photos,pre-deploy}/*; cp "$H/seed.gz" "$b/daily/haru-$a.sqlite.gz"; mkdir "$b/photos/$a"; printf first > "$b/photos/$a/a.jpg"
    echo $a > "$b/last-photo-pair"; printf '{"at":"","db":"%s","photos":"%s"}\n' "$b/daily/haru-$a.sqlite.gz" "$b/photos/$a" > "$H/state/last-backup.json"; ( cd "$b/photos" && eval "$1" )
    raw=$(marks)
  }
  marks() { cat "$b/last-photo-pair" "$H/state/last-backup.json" | sha256sum; }
  lib() { bash -c ". $H/bin/lib.sh; $1"; }
  # $1: 타이머, $2: 때, $3: 남을 사진 폴더, $4: 남을 매일 DB
  clean() {
    echo "$1" > "$H/timer"; CLOCK="$2"; expect 0 lib drop_old_backups; want "사진 폴더 ($1, $2)" "$(ls "$b/photos" | xargs)" "$3"; want "매일 DB" "$(ls "$b/daily" | sed 's/^haru-//; s/\.sqlite\.gz$//' | xargs)" "$4"
    want "두 표식" "$([ "$(marks)" = "$raw" ] && echo 그대로)" 그대로
  }
  # 남은 사진과 DB는 바이트까지 같고, 그것이 정상 쌍으로 보이지는 않는다
  unfit() {
    want "남은 사진" "$(cat "$b/photos/$a/a.jpg" 2>/dev/null)" first; want "가장 새 DB" "$(cmp "$H/seed.gz" "$b/daily/haru-$a.sqlite.gz" && echo 그대로)" 그대로
    want "정상 쌍" "$(lib 'photo_snapshot latest')" ""; expect 1 lib "photo_snapshot verify $b/daily/haru-$a.sqlite.gz $b/photos/$a"
  }
  # 멈춘 서버의 04:10에 기한이 되고, 도는 서버에서도 한참 지났다. $3: 섞인 것이 기한 뒤에도 남으면 그 이름
  mixed() { for mode in paused active; do say "$1 ($mode)"; setup "$2"; clean $mode "2026-12-15 19:10:00" "$4" $a; unfit; clean $mode "2026-12-30 19:10:00" "$a${3:+ $3}" $a; unfit; done; }
  mixed "섞인 것이 없음" : "" $a
  mixed "notes 폴더" "mkdir notes; echo x > notes/reminder; cp $a/a.jpg notes/" notes "$a notes"
  mixed "때로 시작하지만 다른 이름" "cp -r $a $newer-notes" "" "$a $newer-notes"
  mixed "더 새 빈 폴더" "mkdir $newer" "" "$a $newer"
  mixed "더 새 폴더에 상관없는 파일만" "mkdir $newer; echo x > $newer/readme.txt; echo x > $newer/a.jpg.partial" "" "$a $newer"
  mixed "더 새 폴더에 0바이트 사진" "mkdir $newer; : > $newer/a.jpg" "" "$a $newer"
  mixed "더 새 폴더에 잘린 사진" "mkdir $newer; printf fir > $newer/a.jpg" "" "$a $newer"
  mixed "더 새 폴더에 DB가 모르는 사진" "mkdir $newer; printf other > $newer/z.jpg" "" "$a $newer"
  mixed "더 새 폴더에 사진의 링크와 폴더" "mkdir -p $newer/b.png; ln -s ../$a/a.jpg $newer/a.jpg" "" "$a $newer"
  mixed "정식 이름의 링크" "ln -s $a $newer" "" "$a $newer"
  mixed "정식 이름의 파일" "printf first > $newer" "" "$a $newer"

  say "더 새 폴더에도 쓸 수 있는 사진이 있으면 전처럼 가장 새 하나만"
  setup "mkdir $newer; printf second > $newer/b.png"; clean active "2026-12-30 19:10:00" $newer $a; want "남은 사진" "$(cat "$b/photos/$newer/b.png")" second
  say "더 새 배포 전 DB만 남아도 그 DB의 사진을 남김"
  setup "mkdir notes $newer"; cp "$H/seed.gz" "$b/pre-deploy/haru-20261210-000000-next.sqlite.gz"; clean active "2026-12-30 19:10:00" "$a notes" ""; want "남은 사진" "$(cat "$b/photos/$a/a.jpg")" first; want "배포 전 DB" "$(ls "$b/pre-deploy")" haru-20261210-000000-next.sqlite.gz
  say "DB에 맞는 사진이 어디에도 없으면 사진이 든 가장 새 폴더, 사진도 없으면 가장 새 폴더"
  setup "printf fir > $a/a.jpg; mkdir $newer 20261204-090000 notes; echo x > $newer/readme.txt; : > 20261204-090000/b.png"; clean active "2026-12-30 19:10:00" "$a notes" $a
  setup "rm $a/a.jpg; mkdir $newer notes"; clean active "2026-12-30 19:10:00" "$newer notes" $a

  say "가장 새 DB를 읽지 못해 고를 수 없으면 사진이 든 폴더를 모두 남김. 백업은 막히지 않음"
  for mode in "head -c 100 $H/seed.gz" "echo broken" "echo broken | gzip" "gzip < /dev/null"; do
    setup "mkdir $newer 20261204-090000 notes; printf second > $newer/b.png"; bash -c "$mode" > "$b/daily/haru-$a.sqlite.gz"
    clean paused "2026-12-30 19:10:00" "$a $newer notes" $a; want "남은 사진 ($mode)" "$(cat "$b/photos/$a/a.jpg" "$b/photos/$newer/b.png")" firstsecond; want "정상 쌍" "$(lib 'photo_snapshot latest')" ""
  done
  rm "$b/daily"/*; clean paused "2026-12-30 19:10:00" "$a $newer notes" ""

  say "맞는 쌍이 있으면 더 새 폴더에 쓸 수 있는 사진이 있어도 쌍만"
  setup "printf second > $a/b.png; mkdir $newer notes; printf first > $newer/a.jpg"; clean active "2026-12-30 19:10:00" "$a notes" $a; whole $a; want "정상 쌍" "$(lib 'photo_snapshot latest')" "$a $a"

  say "모자란 채로는 새 백업도 되지 않고, 새 쌍이 생기면 다음 치우기부터 보통대로"
  setup "mkdir notes $newer"; mv "$dir/b.png" "$H/b.png"; for mode in 28 29; do CLOCK="2026-12-$mode 19:10:00"; expect 1 "$H/bin/backup.sh"; said 불일치; want "두 표식" "$([ "$(marks)" = "$raw" ] && echo 그대로)" 그대로; unfit; done
  mv "$H/b.png" "$dir/b.png"; CLOCK="2026-12-30 19:10:00"; expect 0 "$H/bin/backup.sh"; both_marks 20261230-191000; whole 20261230-191000; raw=$(marks)
  clean paused "2026-12-31 19:10:00" "20261230-191000 notes" 20261230-191000; clean active "2027-01-20 19:10:00" "20261230-191000 notes" 20261230-191000
}

# ── 공개를 다시 여는 점검의 백업 ──
# 닫고 점검해 쌍 하나($held)를 만든 뒤에 사진 두 장을 확인한 서버. 그 쌍에는 확인이 들어 있지 않다. 진짜 시계는 $real
decided_app() {
  install_app "$1" "$2"; person KEEP; person LATER; undecide; real=$(command -v date)
  say "닫고 점검한 뒤에 사진 두 장을 확인함"
  expect 0 restore --close "첫 전환"; : > "$H/calls"; expect 0 restore --check; closed "점검 뒤" manual; want "터널을 켜려 한 수" "$(starts)" 0; want "사본의 확인한 사진" "$(saved)" 0
  held=$(cat "$H/backups/last-photo-pair"); decide
}
undecide() { q "UPDATE plaza_photos SET review = 'pending', reviewed_at = NULL;"; }
decide() { local photo; for photo in "$KEEP_PHOTO" "$LATER_PHOTO"; do api "$ADMIN" POST "/admin/plaza/photos/$photo/approve" > /dev/null; done; }
# 앱 말고 무엇이든 켜려 한 수. 터널을 켜는 것은 --open뿐이다
starts() { grep -E ' (up|start|restart)( |$)' "$H/calls" | grep -vc ' app$'; }
saved() { gunzip -c "$H/backups/daily/haru-$(cat "$H/backups/last-photo-pair").sqlite.gz" > "$H/saved.sqlite"; sqlite3 -readonly "$H/saved.sqlite" "SELECT count(*) FROM plaza_photos WHERE review = 'approved'"; rm "$H/saved.sqlite"; }
moved() { "$real" -u -d "${held:0:8} ${held:9:2}:${held:11:2}:${held:13:2} UTC $1" '+%Y%m%d-%H%M%S'; }
# $2(--check·--open)가 1이고 닫힌 채이며 터널을 켜려 하지 않는다. $3: 나와야 할 말. 잘못 열렸으면 다음 것을 위해 다시 닫는다
refused() {
  : > "$H/calls"; expect 1 restore "$2"; said "걸림  새 백업이 되지 않아요"; [ -z "$3" ] || said "$3"; closed "$1, $2" manual; want "터널을 켜려 한 수" "$(starts)" 0
  [ -s "$H/state/closed" ] || restore --close "시험" > /dev/null 2>&1
}

# 이번에 부른 진짜 백업이 실패했으면 앞 표식이 같은 초에 있거나 더 새것이어도 걸리고, 되면 --open으로만 열린다
reopen() {
  local held real last act when future; decided_app "$1" o
  # 때(stamp)만 멈춘다. 둘째 값을 주면 backup.sh에서만 그 때다 — 점검이 시작한 초와 백업이 뜬 초가 다른 경우
  freeze() {
    printf '#!/bin/bash\n[ "$*" != "-u +%%Y%%m%%d-%%H%%M%%S" ] || { grep -qa backup.sh /proc/$PPID/cmdline && echo %s || echo %s; exit; }\nexec %s "$@"\n' "${2:-$1}" "$1" "$real" > "$H/shim/date"
    chmod 755 "$H/shim/date"
  }
  shut() {
    last=$(pairs); for act in --check --open; do refused "$1" $act "$2"; done
    want "앞의 쌍과 두 표식" "$([ "$(pairs)" = "$last" ] && echo 그대로)" 그대로; want "사본의 확인한 사진 (지금 $(q "SELECT count(*) FROM plaza_photos WHERE review = 'approved'"))" "$(saved)" 0
  }
  say "여는 백업이 점검의 백업과 같은 초"
  freeze "$held"; shut "같은 초" "같은 시각의 백업이 이미 있어요"
  say "복사하다 실패 — 앞 표식이 같은 초, 1초 뒤, 하루 뒤(시계가 뒤로 맞춰진 서버)"
  printf '#!/bin/bash\n%s "$@"; rm "${!#}/%s.jpg"; exit 23\n' "$(command -v rsync)" "$KEEP_PHOTO" > "$H/shim/rsync"; chmod 755 "$H/shim/rsync"
  freeze "$held" "$(moved "+1 second")"; shut "점검이 앞 표식과 같은 초에 시작" "사진 백업 실패"
  for when in "1 second" "1 day"; do freeze "$(moved "-$when")"; shut "앞 표식이 $when 뒤" "사진 백업 실패"; done
  rm "$H/shim/rsync"
  say "시계가 하루 뒤로 간 채여도 백업이 되면 점검을 지나고, --open만 엶"
  future=$held; : > "$H/calls"; expect 0 restore --check; closed "다시 한 점검" manual; want "터널을 켜려 한 수" "$(starts)" 0; held=$(cat "$H/backups/last-photo-pair"); want "앞 표식보다 앞의 때" "$([[ "$held" < "$future" ]] && echo 예)" 예; both_marks "$held"; whole "$held"; want "사본의 확인한 사진" "$(saved)" 2
  want "치우지 않은 영수증" "$(find "$H/backups/tmp" -mindepth 1 | wc -l)" 0
  rm "$H/shim/date"; : > "$H/calls"; expect 0 restore --open; opened "다시 연 뒤"; want "터널을 켜려 한 수" "$(starts)" 1; want "여는 백업은 또 새것" "$([ "$(cat "$H/backups/last-photo-pair")" != "$held" ] && echo 예)" 예
  held=$(cat "$H/backups/last-photo-pair"); both_marks "$held"; whole "$held"; want "사본의 확인한 사진" "$(saved)" 2; whole "$future"
  want "사진 두 장 (밖에서)" "$(photo outside "$KEEP_PHOTO") $(photo outside "$LATER_PHOTO")" "200 200"
}

# 종료값, 이번에 놓았다는 말(영수증), 두 표식의 경로, 놓인 DB와 사진 가운데 하나라도 어긋나면 걸린다. 백업은 가짜다
claimed() {
  local held real act n=20300101-000000; decided_app "$1" c; mv "$H/bin/backup.sh" "$H/backup.sh"; mkdir "$H/marks"; cp -p "$H/backups/last-photo-pair" "$H/state/last-backup.json" "$H/marks/"
  local b="$H/backups" json="$H/state/last-backup.json"
  fake() { printf '#!/bin/bash\nset -e\n%s\n' "$1" > "$H/bin/backup.sh"; chmod 755 "$H/bin/backup.sh"; }
  back() { rm -rf "$b/daily/haru-$n.sqlite.gz" "$b/photos/$n"; cp -p "$H/marks/last-photo-pair" "$b/"; cp -p "$H/marks/last-backup.json" "$json"; }
  wrong() { say "$1"; fake "$2"; for act in --check --open; do refused "$1" $act; back; done; }
  local db="cp $b/daily/haru-$held.sqlite.gz $b/daily/haru-$n.sqlite.gz" files="cp -r $b/photos/$held $b/photos/$n" mark="echo $n > $b/last-photo-pair" made="[ -z \"\$POB_BACKUP_MADE\" ] || echo $n > \"\$POB_BACKUP_MADE\""
  local json_db="sed -i 's#haru-$held#haru-$n#' $json" json_photos="sed -i 's#photos/$held#photos/$n#' $json"
  say "대조군: 모두 맞으면 지나감"; fake "$db; $files; $mark; $json_db; $json_photos; $made"; expect 0 restore --check; closed "모두 맞음" manual; back
  wrong "아무것도 놓지 않음" ":"
  wrong "놓았다고만 함" "$made"
  wrong "다 놓였지만 이번 호출이 놓은 것이 아님" "$db; $files; $mark; $json_db; $json_photos"
  wrong "다 놓았지만 실패로 끝남" "$db; $files; $mark; $json_db; $json_photos; $made; exit 1"
  wrong "쌍 표식(last-photo-pair)만 앞의 것" "$db; $files; $json_db; $json_photos; $made"
  wrong "성공 표식(last-backup.json)만 앞의 것" "$db; $files; $mark; $made"
  wrong "성공 표식의 사진 경로만 앞의 것" "$db; $files; $mark; $json_db; $made"
  wrong "성공 표식의 DB 경로만 앞의 것" "$db; $files; $mark; $json_photos; $made"
  wrong "성공 표식이 깨짐" "$db; $files; $mark; $made; echo '{\"db\":\"$b/daily/haru-$n.sqlite.gz\"' > $json"
  wrong "사진 폴더가 없음" "$db; $mark; $json_db; $json_photos; $made"
  wrong "DB가 없음" "$files; $mark; $json_db; $json_photos; $made"
  mv "$H/backup.sh" "$H/bin/backup.sh"; both_marks "$held"; whole "$held"; want "사본의 확인한 사진" "$(saved)" 0
}

# 점검이 부른 백업이 도는 사이 다른 백업(B)이 놓는다. B는 사진을 확인하기 전의 DB를 이미 떴고 backup.lock을 쥔 채 기다린다. B도, 뒤의 진짜 백업도, 잠금도 진짜다
overlap() {
  local held real act i=0 was; decided_app "$1" v; mv "$H/bin/backup.sh" "$H/bin/own.sh"; cp "$H/bin/own.sh" "$H/bin/other.sh"
  printf '#!/bin/bash\n[ "$*" != "-u +%%Y%%m%%d-%%H%%M%%S" ] || for who in own other; do ! grep -qa "bin/$who.sh" /proc/$PPID/cmdline || { cat %s/$who.at; exit; }; done\nexec %s "$@"\n' "$H" "$real" > "$H/shim/date"
  printf '#!/bin/bash\n%s "$@" || exit\nif grep -qa bin/other.sh /proc/$PPID/cmdline; then touch %s/waiting; until [ -e %s/go ]; do sleep 0.05; done; elif [ -e %s/cut ]; then rm "${!#}/%s.jpg"; exit 23; fi\n' "$(command -v rsync)" "$H" "$H" "$H" "$KEEP_PHOTO" > "$H/shim/rsync"; chmod 755 "$H"/shim/{date,rsync}
  # 점검이 부를 것: 놓지 않고 0으로 끝나는 가짜(none) 또는 진짜 백업(own). B가 잠금을 쥐고 있는 것을 보고 나서 B를 놓아 준다
  call() {
    printf '#!/bin/bash\nexec 7> %s/state/backup.lock; flock -n 7 && echo 비어 있음 > %s/lock || echo 쥐고 있음 > %s/lock; exec 7>&-; touch %s/go\n%s\n' "$H" "$H" "$H" "$H" \
      "$([ "$1" = own ] && echo "exec $H/bin/own.sh" || echo "exec 8> $H/state/backup.lock; flock -w 60 8")" > "$H/bin/backup.sh"; chmod 755 "$H/bin/backup.sh"
  }
  # B를 띄워 확인 전 DB를 뜨게 하고 나서 사진을 확인한다. $1: B의 때, $2: 이번 백업의 때
  start() { moved "$1" > "$H/other.at"; moved "$2" > "$H/own.at"; undecide; rm -f "$H/go" "$H/waiting"; "$H/bin/other.sh" > "$H/other.log" 2>&1 & other=$!; for _ in $(seq 200); do [ ! -e "$H/waiting" ] || break; sleep 0.05; done; decide; }
  # 걸린 뒤: B가 놓은 쌍과 표식, 앞의 쌍이 그대로 남는다 (지우거나 되돌리지 않는다)
  kept() { wait $other; want "B의 끝 코드" $? 0; want "부를 때 잠금" "$(cat "$H/lock")" "$1"; both_marks "$(cat "$H/other.at")"; whole "$(cat "$H/other.at")"; whole "$held"; want "사본의 확인한 사진" "$(saved)" 0; }
  local name b own; while IFS='|' read -r -u 4 name b own; do
    for act in --check --open; do i=$((i + 1))
      say "$name — 이번 백업은 놓지 않고 0"; call none; start "${b//N/$((i * 10))}" "${own//N/$((i * 10))}"; refused "$name, 놓지 않음" $act "다시 부르세요"; kept "쥐고 있음"
    done
    [ "$b" = "$own" ] || continue
    for act in --check --open; do i=$((i + 1)); say "$name — 진짜 백업은 이름이 겹쳐 실패"; call own; start "${b//N/$((i * 10))}" "${own//N/$((i * 10))}"; refused "$name, 겹침" $act "같은 시각의 백업이 이미 있어요"; kept "쥐고 있음"; done
  done 4<<'WHEN'
B와 이번이 다른 초|+N seconds|+N seconds 1 second
B와 이번이 같은 초|+N seconds|+N seconds
앞 쌍보다 앞의 같은 초|-N seconds|-N seconds
WHEN
  for act in --check --open; do i=$((i + 10)); say "진짜 백업이 B 다음에 복사하다 실패"; call own; touch "$H/cut"; start "+$i minutes" "+$i minutes 1 second"; refused "복사 실패" $act "사진 백업 실패"; kept "쥐고 있음"; rm "$H/cut"; done
  for act in --check --open; do i=$((i + 10)); say "B가 먼저 다 끝난 뒤 — 이번 백업은 놓지 않고 0"; call none; start "+$i minutes" "+$i minutes"; touch "$H/go"; wait $other; refused "B가 먼저 끝남" $act "다시 부르세요"; kept "비어 있음"; done
  for act in --check --open; do
    i=$((i + 10)); say "이번 백업이 된 바로 뒤에 다른 백업이 또 놓음 — 이번 것인지 확인하지 못해 걸리고, 둘 다 남음"; moved "+$i minutes" > "$H/own.at"; moved "+$i minutes 1 second" > "$H/other.at"; touch "$H/go"
    printf '#!/bin/bash\n%s/bin/own.sh && env -u POB_BACKUP_MADE %s/bin/other.sh\n' "$H" "$H" > "$H/bin/backup.sh"; refused "뒤에 또 놓음" $act "다시 부르세요"; both_marks "$(cat "$H/other.at")"; whole "$(cat "$H/own.at")"; whole "$(cat "$H/other.at")"
  done
  say "B와 겹쳐도 이번 백업이 되면 지나감 — 확인한 두 장이 든 이번 쌍, --open만 엶"
  for act in --check --open; do
    i=$((i + 10)); call own; start "+$i minutes" "+$i minutes 1 second"; : > "$H/calls"; expect 0 restore $act; wait $other; want "B의 끝 코드" $? 0; want "부를 때 잠금" "$(cat "$H/lock")" "쥐고 있음"
    both_marks "$(cat "$H/own.at")"; whole "$(cat "$H/own.at")"; whole "$(cat "$H/other.at")"; whole "$held"; want "사본의 확인한 사진" "$(saved)" 2
    if [ $act = --check ]; then closed "겹친 점검" manual; want "터널을 켜려 한 수" "$(starts)" 0; else opened "겹친 재개"; want "터널을 켜려 한 수" "$(starts)" 1; fi
  done
  want "모으던 것과 영수증" "$(find "$H/backups/tmp" -mindepth 1 | wc -l)" 0
}

one() { # 묶음 하나를 돌고 치운다
  local name="$1" bad=""
  "$name" "$WORK/$name"
  if [ -n "$PROJECT" ]; then
    [ ! -f /.dockerenv ] || docker network disconnect "${PROJECT}_pob" "$(hostname)" 2>/dev/null
    dc down -v > /dev/null
    [ ! -f "$H/tags" ] || sort -u "$H/tags" | while read -r tag; do "$(PATH=${PATH#"$H"/shim:} command -v docker)" rmi "$tag" > /dev/null 2>&1; done
  fi
  [ -z "$bad" ]
}

[ "$(id -u)" = 0 ] && [ "$(uname)" = Linux ] || { echo "리눅스에서 root로 돌려 주세요" >&2; exit 2; }
OLD="$POB_TEST_OLD"
[ $# -gt 0 ] || set -- manual locked stopped killed auto failed backup expired paused partial reopen claimed overlap ${OLD:+first firstfail firstdown firstold}
[[ " $*" != *" first"* || -f "$OLD/scripts/deploy/deploy.sh" ]] || { echo "POB_TEST_OLD에 앞 버전의 폴더를 주세요" >&2; exit 2; }
[ -z "$(printf '%s\n' "$@" | grep -vx 'backup\|paused\|partial')" ] || docker image inspect "$IMAGE" > /dev/null 2>&1 || { echo "POB_TEST_IMAGE에 있는 앱 이미지를 주세요 (pob-app:<태그>)" >&2; exit 2; }
WORK=$(mktemp -d "$DIR/pob-restore-public.XXXXXXXX") && chmod 711 "$WORK" || exit 2
for name in "$@"; do ( one "$name" > "$WORK/$name.log" 2>&1; echo $? > "$WORK/$name.code" ) & done; wait
code=0
for name in "$@"; do
  printf '\n######## %s\n' "$name"; cat "$WORK/$name.log"
  [ "$(cat "$WORK/$name.code")" = 0 ] || code=1
done
echo; for name in "$@"; do echo "$name: $([ "$(cat "$WORK/$name.code")" = 0 ] && echo 통과 || echo 실패) (맞음 $(grep -c '^맞음' "$WORK/$name.log"), 다름 $(grep -c '^다름' "$WORK/$name.log"))"; done
if [ $code = 0 ]; then rm -rf -- "$WORK"; else echo "남긴 폴더: $WORK"; fi
exit $code
