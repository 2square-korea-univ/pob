#!/bin/bash
# 복원하는 동안과 그 뒤에 밖에서 앱에 닿지 않는지, 점검을 마친 --open으로만 다시 열리는지 본다 (docs/OPERATIONS.md "백업과 복원").
# 진짜 restore.sh·deploy.sh·rollback.sh·backup.sh를 진짜 docker compose와 앱 이미지로 돌린다. 리눅스에서 root로. 운영 서버에서는 돌리지 않는다.
#
#   POB_TEST_IMAGE=pob-app:<태그> scripts/tests/restore-public.sh [manual|locked|stopped|killed|auto|failed|backup]…   (안 주면 모두, 함께 돈다)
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
  want "타이머 뒤 터널" "$(running tunnel)" 멈춤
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
  expect 1 restore --open; said "어디에도 없음 1"; closed "사진이 없을 때" done; mv "$H/kept.jpg" "$H/data/plaza-photos-gated/$KEEP_PHOTO.jpg"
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
  expect 2 restore "$(newest daily)"; said "배포나 복원이 도는 중"; opened "잠긴 뒤"; wait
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
  cp -r "$ROOT/server/drizzle" "$H/drizzle-bad"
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

# 매일 백업: 사진이 모자라면 앞의 정상 백업과 표시가 그대로다. 앱도 Docker도 없이 본다
backup() {
  H="$1"; export POB_HOME="$H"; mkdir -p "$H"/{bin,data,shim}; chmod 711 "$H"; install -m 755 "$ROOT"/scripts/deploy/*.sh "$H/bin/"
  printf 'APP_UID=1000\nCOMPOSE_PROJECT=pobtest%sb\n' $$ > "$H/deploy.env"
  chown 1000:1000 "$H/data"; local dir="$H/data/plaza-photos-gated" old="$H/data/plaza-photos"; q() { setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp sqlite3 "$H/data/haru-dungeon.sqlite" "$1"; }
  q "CREATE TABLE plaza_photos (id, mime, bytes); INSERT INTO plaza_photos VALUES ('a', 'image/jpeg', 5), ('b', 'image/png', 6);"
  mkdir "$dir"; printf first > "$dir/a.jpg"; printf second > "$dir/b.png"; ln -s closed-by-photo-review "$old"; touch -d '3 days ago' "$dir"/*; chown -R 1000:1000 "$dir"
  sum() { ( cd "$H" && find backups/daily backups/photos backups/last-photo-pair state/last-backup.json -printf '%p %i %s %T@\n' | sort | sha256sum; find backups/photos backups/daily -type f -exec sha256sum {} + | sort ) 2>/dev/null; }
  expect 0 "$H/bin/backup.sh"; echo 20260101-000000 > "$H/backups/last-photo-pair" # PR 99의 성공 표식 — 이 스크립트는 만지지 않는다
  local good; good=$(sum); want "사본" "$(find "$H/backups/photos" -type f | wc -l)" 2
  refuse() { sleep 1.1; expect 1 "$H/bin/backup.sh"; want "앞의 DB·사진·두 표식 ($1)" "$([ "$(sum)" = "$good" ] && echo 그대로)" 그대로; want "모으던 것" "$(find "$H/backups/tmp" -mindepth 1 | wc -l)" 0; }
  say "모자란 사진"
  mv "$dir/b.png" "$H/b.png"; refuse 없음
  rm "$old"; mkdir "$old"; cp "$H/b.png" "$old/b.png"; refuse "옛 자리에만 있음"; rm -r "$old"; ln -s closed-by-photo-review "$old"
  printf seco > "$dir/b.png"; refuse "크기가 다름"; rm "$dir/b.png"
  ln -s "$H/b.png" "$dir/b.png"; refuse "링크"; rm "$dir/b.png"; mkdir "$dir/b.png"; refuse "폴더"; rmdir "$dir/b.png"
  mv "$dir" "$dir.away"; refuse "사진 폴더가 없음"; mv "$dir.away" "$dir"; mv "$H/b.png" "$dir/b.png"
  say "복사 실패와 이상한 줄"
  printf '#!/bin/bash\n%s "$@"; exit 23\n' "$(command -v rsync)" > "$H/shim/rsync"; chmod 755 "$H/shim/rsync"; PATH="$H/shim:$PATH" refuse "복사가 실패로 끝남"
  q "INSERT INTO plaza_photos VALUES ('../photos/a', 'image/jpeg', 5);"; refuse "폴더 밖을 거쳐 가리키는 번호"; q "DELETE FROM plaza_photos WHERE id = '../photos/a';"
  q "INSERT INTO plaza_photos VALUES ('c', 'image/gif', 5);"; cp "$dir/a.jpg" "$dir/c.jpg"; refuse "모르는 종류"; q "DELETE FROM plaza_photos WHERE id = 'c';"; rm "$dir/c.jpg"
  say "모으는 사이 타이머가 치워도(사진의 mtime은 사흘 전) 온전하고, 한 번만 놓인다"
  printf '#!/bin/bash\n%s "$@" || exit; bash -c ". %s/bin/lib.sh; drop_old_backups"\n' "$(command -v rsync)" "$H" > "$H/shim/rsync"
  sleep 1.1; PATH="$H/shim:$PATH" expect 0 "$H/bin/backup.sh"; want "사본 (DB, 사진 폴더)" "$(find "$H/backups/daily" -type f | wc -l), $(find "$H/backups/photos" -mindepth 1 -maxdepth 1 | wc -l)" "2, 2"
  want "바뀌지 않은 사진은 하드링크" "$(find "$H/backups/photos" -name b.png -printf '%i\n' | sort -u | wc -l)" 1; want "표시" "$(grep -c "$(newest daily)" "$H/state/last-backup.json")" 1
  want "PR 99의 표식" "$(cat "$H/backups/last-photo-pair")" 20260101-000000
  say "사진 표가 없는 옛 DB"
  q "DROP TABLE plaza_photos;"; sleep 1.1; expect 0 "$H/bin/backup.sh"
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
[ $# -gt 0 ] || set -- manual locked stopped killed auto failed backup
[ "$*" = backup ] || docker image inspect "$IMAGE" > /dev/null 2>&1 || { echo "POB_TEST_IMAGE에 있는 앱 이미지를 주세요 (pob-app:<태그>)" >&2; exit 2; }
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
