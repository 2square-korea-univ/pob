#!/bin/bash
set -eo pipefail
cd "$(dirname "$0")/../deploy"
work=$(mktemp -d /tmp/pob-recovery.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
chmod 711 "$work"
export clock POB_HOME
systemctl() { [[ "$*" == 'is-active --quiet pob-deploy.timer' ]] || exit 5; return 3; }
date() {
  if [[ "$1 $2" == '-u -d' && "$3" == -* ]]; then
    command date -u -d "$clock UTC $3" "$4"
  elif [[ "$1" == -u && "$2" == +* ]]; then
    command date -u -d "$clock UTC" "$2"
  else
    command date "$@"
  fi
}
docker() {
  [[ "$1" == compose && "$3" == pob-test && "$*" == *" app"* ]] || exit 6
  case "$6" in stop|start|ps|logs|exec) return 0 ;; *) exit 7 ;; esac
}
export -f date systemctl docker
init() {
  POB_HOME="$work/$1"
  mkdir -p "$POB_HOME"/{data,backups}
  chmod 711 "$POB_HOME" "$POB_HOME/backups"
  printf 'APP_UID=%s\nCOMPOSE_PROJECT=pob-test\n' "${TEST_UID:-$(id -u)}" > "$POB_HOME/deploy.env"
  . ./lib.sh
  chown "$APP_UID:$APP_UID" "$DATA_DIR"
  touch "$LIVE_COMPOSE"
  as_app sqlite3 "$DB_FILE" "
    CREATE TABLE users(id PRIMARY KEY);
    CREATE TABLE entries(id PRIMARY KEY, raw_text);
    CREATE TABLE deleted_entries(id PRIMARY KEY);
    CREATE TABLE feed_posts(id PRIMARY KEY, adventure_id TEXT);
    CREATE TABLE plaza_posts(id PRIMARY KEY, moderation);
    CREATE TABLE plaza_photos(id PRIMARY KEY, mime, bytes);
    INSERT INTO entries VALUES(1, 'keep');
    INSERT INTO plaza_photos VALUES('a', 'image/png', 5), ('b', 'image/png', 6);"
  as_app mkdir "$PHOTO_DIR"
  printf 'first' > "$PHOTO_DIR/a.png"
  printf 'second' > "$PHOTO_DIR/b.png"
  chown "$APP_UID:$APP_UID" "$PHOTO_DIR"/*.png
  clock='2026-12-02 09:00:00'
  bash backup.sh
  good="$POB_HOME/backups/daily/haru-20261202-090000.sqlite.gz"
  photos="$POB_HOME/backups/photos"
  first="$photos/20261202-090000"
  later="$photos/20261203-191000"
  state="$STATE/last-backup.json"
  grep -q "$first" "$state"
  cmp "$first/a.png" "$PHOTO_DIR/a.png"
}
check_pair() {
  gzip -t "$good"
  cmp "$first/a.png" "$PHOTO_DIR/a.png"
  cmp "$first/b.png" "$PHOTO_DIR/b.png"
}
check_boundary() {
  for clock in '2026-12-15 19:10:00' '2026-12-16 19:10:00'; do
    drop_old_backups
    check_pair
    [[ -f "$photos/notes/marker" ]]
  done
}
notes() { mkdir "$photos/notes"; touch "$photos/notes/marker"; }

lost_after_success() {
  init "$1"
  notes
  clock='2026-12-03 19:10:00'
  bash backup.sh
  local second="$POB_HOME/backups/daily/haru-20261203-191000.sqlite.gz"
  grep -q "$later" "$state"
  grep -qx '20261203-191000' "$POB_HOME/backups/last-photo-pair"
  [[ "$first/b.png" -ef "$later/b.png" ]]
  case "$1" in
    missing) mv "$later/b.png" "$work/missing.png" ;;
    short) printf x > "$work/short.png"; mv "$work/short.png" "$later/b.png" ;;
    missing-db) mv "$second" "$work/missing.gz" ;;
    corrupt-db) printf 'broken' | gzip > "$second" ;;
    empty-db) gzip -c /dev/null > "$second" ;;
    *) exit 10 ;;
  esac
  check_boundary
  [[ "$(photo_snapshot latest)" == '20261202-090000 20261202-090000' ]]
  as_app sqlite3 "$DB_FILE" "UPDATE entries SET raw_text='changed';"
  printf 'changed' > "$PHOTO_DIR/a.png"
  bash restore.sh "$good" "$first"
  [[ "$(as_app sqlite3 "$DB_FILE" 'PRAGMA integrity_check; SELECT raw_text FROM entries; SELECT count(*) FROM plaza_photos')" == $'ok\nkeep\n2' ]]
  check_pair
  echo "PASS $1 after success, previous database and both photos restored"
}

if [[ "$1" == loss ]]; then
  lost_after_success "$2"
  exit 0
fi

if [[ "$1" != partial ]]; then
  init notes
  notes
  check_boundary
  echo 'PASS notes cannot displace the latest pair'
  if [[ "$1" == notes ]]; then exit 0; fi
fi

init partial
notes
clock='2026-12-03 19:10:00'
printf 'a.png\nmissing.png\n' > "$work/file-list"
rsync() { command rsync --files-from="$POB_HOME/../file-list" "$@"; }
export -f rsync
if bash backup.sh; then exit 8; fi
unset -f rsync
grep -q "$first" "$state"
check_boundary
[[ ! -e "$later" ]]
clock='2026-12-17 11:00:00'
printf 'missing.png\n' > "$work/file-list"
rsync() { command rsync --files-from="$POB_HOME/../file-list" "$@"; }
export -f rsync
if bash backup.sh; then exit 8; fi
unset -f rsync
[[ ! -e "$photos/20261217-110000" && ! -e "$POB_HOME/backups/daily/haru-20261217-110000.sqlite.gz" ]]
clock='2026-12-17 12:00:00'
rsync() { command rsync --exclude=b.png "$@"; }
export -f rsync
if bash backup.sh; then echo 'incomplete photo set was published'; exit 10; fi
unset -f rsync
grep -q "$first" "$state"
[[ ! -e "$photos/20261217-120000" && ! -e "$POB_HOME/backups/daily/haru-20261217-120000.sqlite.gz" ]]
printf 'not-json' > "$state"
drop_old_backups
check_pair
rm "$state" "$STATE/status.json"
drop_old_backups
check_pair
echo 'PASS partial copy, missing and corrupt status'

as_app sqlite3 "$DB_FILE" "UPDATE entries SET raw_text='changed';"
printf 'changed' > "$PHOTO_DIR/a.png"
printf 'invalid' | gzip > "$work/bad.gz"
if bash restore.sh "$work/bad.gz" "$first"; then exit 9; fi
[[ "$(as_app sqlite3 "$DB_FILE" 'SELECT raw_text FROM entries')" == changed ]]
clock='2026-12-17 19:10:00'
bash restore.sh "$good" "$first"
[[ "$(as_app sqlite3 "$DB_FILE" 'PRAGMA integrity_check; SELECT raw_text FROM entries')" == $'ok\nkeep' ]]
check_pair
gzip -dc "$POB_HOME/backups/pre-restore/haru-20261217-191000.sqlite.gz" > "$work/pre.sqlite"
[[ "$(sqlite3 "$work/pre.sqlite" 'PRAGMA integrity_check; SELECT raw_text FROM entries')" == $'ok\nchanged' ]]
echo 'PASS SQLite and photos restored, pre-restore safety copy intact'

init empty
clock='2026-12-03 19:10:00'
second="$photos/20261203-191000"
bash backup.sh
[[ "$first/a.png" -ef "$second/a.png" ]]
clock='2026-12-04 19:10:00'
later="$photos/20261204-191000"
as_app sqlite3 "$DB_FILE" 'DELETE FROM plaza_photos'
rm "$PHOTO_DIR/a.png" "$PHOTO_DIR/b.png"
bash backup.sh
[[ -d "$later" && -z "$(ls -A "$later")" ]]
printf 'broken' > "$state"
clock='2027-01-01 19:10:00'
drop_old_backups
[[ -d "$later" && ! -e "$first" && ! -e "$good" && ! -e "$second" ]]
gzip -t "$POB_HOME/backups/daily/haru-20261204-191000.sqlite.gz"
echo 'PASS successful empty photos replace prior point'

init legacy
notes
rm "$POB_HOME/backups/last-photo-pair"
mv "$first" "$photos/20261202-090003"
first="$photos/20261202-090003"
printf '{"at":"2026-12-02T09:00:05Z","db":"%s","photos":"%s"}\n' "$good" "$first" > "$state"
mkdir "$later"
cp "$first/a.png" "$later/a.png"
cp "$good" "$POB_HOME/backups/daily/haru-20261203-191000.sqlite.gz"
clock='2026-12-15 19:10:00'
printf '20261203-191000\n' > "$POB_HOME/backups/last-photo-pair"
drop_old_backups
check_pair
rm "$POB_HOME/backups/last-photo-pair"
drop_old_backups
check_pair
printf '{"db":"%s","photos":"%s"}\n' "$POB_HOME/backups/daily/haru-20261203-191000.sqlite.gz" "$later" > "$state"
drop_old_backups
check_pair
printf 'broken' > "$state"
rm "$STATE/status.json"
check_boundary
echo 'PASS legacy timestamps, partial legacy folder, missing status'

if [[ -z "$1" ]]; then
  for mode in missing short missing-db corrupt-db empty-db; do lost_after_success "$mode"; done
fi
