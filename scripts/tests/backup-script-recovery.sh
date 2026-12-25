#!/bin/bash
set -eo pipefail
[[ $EUID == 0 && $(uname -s) == Linux ]] || exit 2
cd "$(dirname "$0")/../.."
work=$(mktemp -d /tmp/pob-script-recovery.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
chmod 711 "$work"
export POB_HOME="$work/host" HOME="$work" GIT_CONFIG_NOSYSTEM=1 GIT_ALLOW_PROTOCOL=file
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY
export clock='2026-12-01 19:10:00' expected busy=''
bin="$POB_HOME/bin"
state="$POB_HOME/state"
source_repo="$work/release"
mkdir -p "$bin" "$state" "$POB_HOME"/{data,backups} "$source_repo"/{scripts,deploy}
chmod 711 "$POB_HOME" "$POB_HOME/backups"
printf 'APP_UID=1000\nCOMPOSE_PROJECT=script-test\nHEALTH_TIMEOUT=2\nREPO_URL=%s\n' "$source_repo" > "$POB_HOME/deploy.env"

awk '/^<!-- backup-script-recovery:start -->$/ {block=1; next}
     /^<!-- backup-script-recovery:end -->$/ {block=0; found++}
     block && !/^```/ {print}
     END {if (found != 1 || block) exit 1}' docs/BACKUP_SCRIPT_RECOVERY.md > "$work/recover.sh"
bash -n "$work/recover.sh"

systemctl() {
  case "$*" in
    'show --value -p LoadState pob-'*)
      if [[ $5 == "${missing_unit:-}" ]]; then echo not-found; else echo loaded; fi ;;
    'show --value -p ActiveState pob-'*)
      if [[ $5 == "$busy" ]]; then echo active; else echo inactive; fi ;;
    'is-active --quiet pob-deploy.timer') return 3 ;;
    *) exit 70 ;;
  esac
}
date() {
  if [[ "$1 $2" == '-u -d' && $3 == -* ]]; then
    command date -u -d "$clock UTC $3" "$4"
  elif [[ $1 == -u && $2 == +* ]]; then
    command date -u -d "$clock UTC" "$2"
  else
    command date "$@"
  fi
}
docker() {
  case "$1 $2" in
    'build '*|'image inspect'|'image ls') return 0 ;;
    'compose -p')
      [[ $3 == script-test && $5 == "$POB_HOME/state/"* ]] || exit 71
      case "$6" in
        logs|run) return 0 ;;
        up) [[ $POB_TAG == "${expected:0:12}" ]] ;;
        exec) printf '{"commit":"%s"}\n' "$expected" ;;
        *) exit 72 ;;
      esac ;;
    *) exit 73 ;;
  esac
}
export -f systemctl date docker

cp -R scripts/deploy "$source_repo/scripts/"
release() {
  git -C "$source_repo" add deploy scripts
  git -C "$source_repo" -c user.name=test -c user.email=test@example.invalid commit -qm "[POB-51] $1"
  git -C "$source_repo" rev-parse HEAD
}
git init -q -b main "$source_repo"
printf 'app: first\n' > "$source_repo/deploy/compose.yaml"
export TO_SHA FROM_SHA FROM_SET APP_SHA
TO_SHA=$(release first)
APP_SHA=$TO_SHA
install -m 755 "$source_repo"/scripts/deploy/*.sh "$bin/"
printf '%s\n' "$APP_SHA" > "$state/live-commit"
printf '%s\n' "${APP_SHA:0:12}" > "$state/live-tag"
cp "$source_repo/deploy/compose.yaml" "$state/compose.yaml"
printf 'app: second\n' > "$source_repo/deploy/compose.yaml"
for name in backup.sh lib.sh; do printf '\n' >> "$source_repo/scripts/deploy/$name"; done
printf '\n' >> "$source_repo/scripts/deploy/restore.sh"
incompatible=$(release incompatible)
cp scripts/deploy/restore.sh "$source_repo/scripts/deploy/restore.sh"
FROM_SHA=$(release second)
FROM_SET=c2531c6669aaf5f7d86d79863509fd822e0a3fb150ada1f36a3f886870add767
incompatible_set=0ab37871aab127a3824dabcf1e0ab0c1d3b4b8dae2c18e0159b57e8ce9fa3a7c
check_files() {
  local name
  for name in backup deploy install lib restore rollback status; do
    git -C "$source_repo" cat-file blob "$2:scripts/deploy/$name.sh" | cmp - "$1/$name.sh"
  done
}

db="$POB_HOME/data/haru-dungeon.sqlite"
photo_dir=$( . "$bin/lib.sh"; printf '%s' "$PHOTO_DIR" )
legacy="$POB_HOME/data/plaza-photos"
case "$photo_dir" in
  "$legacy") wrong="$legacy-gated" ;;
  "$legacy-gated")
    ln -s closed-by-photo-review "$legacy"
    wrong="$POB_HOME/data/unrelated" ;;
  *) echo 'REJECT unexpected photo directory' >&2; exit 2 ;;
esac
mkdir "$photo_dir" "$wrong"
photo="$photo_dir/sample.png"
python3 - "$photo" <<'PY'
import struct, sys, zlib
def chunk(kind, data):
    return struct.pack('!I', len(data)) + kind + data + struct.pack('!I', zlib.crc32(kind + data))
with open(sys.argv[1], 'wb') as out:
    out.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('!2I5B',1,1,8,2,0,0,0))
              + chunk(b'IDAT', zlib.compress(b'\x00\x13\x44\xa0')) + chunk(b'IEND', b''))
PY
sqlite3 "$db" "CREATE TABLE users(id PRIMARY KEY); INSERT INTO users VALUES(1);
  CREATE TABLE entries(id PRIMARY KEY, raw_text); INSERT INTO entries VALUES(1,'preserve');
  CREATE TABLE plaza_photos(id PRIMARY KEY, mime, bytes, owner REFERENCES users(id));
  INSERT INTO plaza_photos VALUES('sample','image/png',$(stat -c %s "$photo"),1);"
chown -R 1000:1000 "$POB_HOME/data"
bash "$bin/backup.sh" > "$work/initial.log"
b="$POB_HOME/backups"
first="$b/daily/haru-20261201-191000.sqlite.gz"
first_photo="$b/photos/20261201-191000/sample.png"
preserved=("$db" "$photo" "$first" "$first_photo" "$state/last-backup.json" "$b/last-photo-pair")
mkdir "$work/preserved"
cp --parents "${preserved[@]}" "$work/preserved"
check_preserved() {
  local file
  for file in "${preserved[@]}"; do cmp "$file" "$work/preserved$file"; done
  if [[ $photo_dir == "$legacy-gated" ]]; then
    [[ ! -e $legacy && $(readlink "$legacy") == closed-by-photo-review ]]
  fi
}
check_photo_failures() {
  local defect clock='2026-12-02 19:10:00'
  for defect in wrong-directory missing short; do
    mv "$photo" "$work/full"
    if [[ $defect == wrong-directory ]]; then cp "$work/full" "$wrong/sample.png"; fi
    if [[ $defect == short ]]; then head -c 8 "$work/full" > "$photo"; fi
    if bash "$bin/backup.sh" > "$work/failure" 2>&1; then exit 5; fi
    grep -q 'DB와 사진 사본 불일치' "$work/failure"
    [[ ! -e "$b/daily/haru-20261202-191000.sqlite.gz" && ! -e "$b/photos/20261202-191000" ]]
    if [[ $defect == wrong-directory ]]; then
      cmp "$work/full" "$wrong/sample.png"
      mv "$wrong/sample.png" "$work/decoy"
    fi
    mv "$work/full" "$photo"
    check_preserved
  done
  echo "PASS ${photo_dir##*/}: wrong directory, missing and truncated photos blocked, previous pair and markers intact"
}
cmp "$photo" "$first_photo"
check_photo_failures
expected=$FROM_SHA
bash "$bin/deploy.sh" > "$work/deploy.log"
[[ $(cat "$state/live-commit") == "$FROM_SHA" && $(cat "$state/prev-commit") == "$APP_SHA" ]]
check_files "$bin" "$FROM_SHA"
expected=$APP_SHA
bash "$bin/rollback.sh" > "$work/rollback.log"
[[ $(cat "$state/live-commit") == "$APP_SHA" && $(cat "$state/failed-commit") == "$FROM_SHA" ]]
git -C "$source_repo" show "$APP_SHA:deploy/compose.yaml" | cmp - "$state/compose.yaml"
check_files "$bin" "$FROM_SHA"
if cmp -s "$bin/lib.sh" scripts/deploy/lib.sh || cmp -s "$bin/backup.sh" scripts/deploy/backup.sh; then exit 3; fi
check_preserved
echo 'PASS deploy installed seven files, app rollback kept the later scripts and existing backup'

verify_original() {
  check_files "$bin" "$FROM_SHA"
  check_preserved
}
refuse() {
  if bash "$work/recover.sh" > "$work/refused" 2>&1; then exit 4; fi
  verify_original
}
for busy in pob-deploy.timer pob-backup.timer pob-deploy.service pob-backup.service; do refuse; done
busy=''
missing_unit=pob-backup.timer refuse
for lock in deploy backup; do
  (exec 6>>"$state/$lock.lock"; flock -n 6; refuse)
done
APP_SHA=$FROM_SHA refuse
FROM_SET=$(printf '%064d' 0) refuse
if ! grep -qx 'REJECT unapproved source bundle' "$work/refused"; then
  cat "$work/refused" >&2
  exit 1
fi
TO_SHA=$FROM_SHA refuse
grep -qx 'REJECT unapproved target bundle' "$work/refused"
git -C "$source_repo" show "$incompatible:scripts/deploy/restore.sh" > "$bin/restore.sh"
if FROM_SHA=$incompatible FROM_SET=$incompatible_set \
   bash "$work/recover.sh" > "$work/conflict" 2>&1; then exit 6; fi
grep -qx 'REJECT dependency restore.sh' "$work/conflict"
check_files "$bin" "$incompatible"
install -m 755 scripts/deploy/restore.sh "$bin/restore.sh"
verify_original
echo 'PASS active or missing units, lock contention, wrong app, unapproved target, wrong source and restore drift refused'

mv() {
  if [[ $2 == */stage/backup.sh ]]; then
    cp "$POB_HOME/bin/lib.sh" "$HOME/partial-lib"
    command mv "$2" "$HOME/withheld"
  elif [[ $2 == */fallback/lib.sh && ${fail_revert:-} == yes ]]; then
    command mv "$2" "$HOME/withheld-revert"
  fi
  command mv "$@"
}
export -f mv
rc=0
bash "$work/recover.sh" > "$work/interrupted" 2>&1 || rc=$?
[[ $rc == 1 ]]
grep -q 'original verified' "$work/interrupted"
cmp "$work/partial-lib" scripts/deploy/lib.sh
verify_original
saved=$(sed -n 's/^recovery=//p' "$work/interrupted")
check_files "$saved/before" "$FROM_SHA"
echo 'PASS second move failed after lib.sh changed, original seven files and good pair preserved'

rc=0
fail_revert=yes bash "$work/recover.sh" > "$work/incomplete" 2>&1 || rc=$?
unset -f mv
[[ $rc == 2 ]]
grep -q 'incomplete recovery' "$work/incomplete"
saved=$(sed -n 's/^recovery=//p' "$work/incomplete")
check_files "$saved/before" "$FROM_SHA"
refuse_mixed=0
bash "$work/recover.sh" > "$work/mixed" 2>&1 || refuse_mixed=$?
[[ $refuse_mixed != 0 ]]
(
  exec 9>>"$state/deploy.lock"; flock -n 9
  exec 8>>"$state/backup.lock"; flock -n 8
  for name in lib.sh backup.sh; do
    cp -p "$saved/before/$name" "$saved/$name"
    mv -T "$saved/$name" "$bin/$name"
  done
  verify_original
)
echo 'PASS interrupted fallback halted, mixed set refused, preserved originals recovered under locks'

bash "$work/recover.sh" > "$work/success"
grep -q '^target verified' "$work/success"
saved=$(sed -n 's/^recovery=//p' "$work/success")
check_files "$saved/before" "$FROM_SHA"
check_files "$bin" "$TO_SHA"
stat -c %i "$bin"/{backup,lib}.sh > "$work/inodes"
bash "$work/recover.sh" > "$work/repeat"
grep -q '^already verified' "$work/repeat"
stat -c %i "$bin"/{backup,lib}.sh | cmp - "$work/inodes"
check_files "$bin" "$TO_SHA"
check_preserved
echo 'PASS verified target, repeat without replacement, original copy and data intact'

check_photo_failures

clock='2026-12-03 19:10:00'
bash "$bin/backup.sh" > "$work/next.log"
[[ $(cat "$b/last-photo-pair") == 20261203-191000 ]]
grep -Fq "$b/daily/haru-20261203-191000.sqlite.gz" "$state/last-backup.json"
for stamp in 20261201-191000 20261203-191000; do
  gzip -dc "$b/daily/haru-$stamp.sqlite.gz" > "$work/$stamp.sqlite"
  cmp "$b/photos/$stamp/sample.png" "$photo"
  rows=$(sqlite3 "$work/$stamp.sqlite" "PRAGMA integrity_check; SELECT count(*) FROM pragma_foreign_key_check;
    SELECT raw_text FROM entries; SELECT id,mime,bytes FROM plaza_photos;")
  [[ $rows == $'ok\n0\npreserve\nsample|image/png|'$(stat -c %s "$photo") ]]
done
echo 'PASS next daily published, both pairs readable, integrity, FK, original text and PNG bytes verified'
