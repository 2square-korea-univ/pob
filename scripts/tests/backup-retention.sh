#!/bin/bash
# Linux의 GNU date와 find로 실행한다. 타이머 상태와 현재 시각만 고정한다.
set -eo pipefail
export POB_HOME
POB_HOME=$(mktemp -d /tmp/pob-retention.XXXXXXXX)
trap 'rm -rf -- "$POB_HOME"' EXIT
printf 'APP_UID=%s\n' "$(id -u)" > "$POB_HOME/deploy.env"
. "$(dirname "$0")/../deploy/lib.sh"

systemctl() { [[ "$*" == 'is-active --quiet pob-deploy.timer' && "$timer" == active ]]; }
date() {
  if [[ "$1 $2" == '-u -d' && "$3" == -* ]]; then
    command date -u -d "$clock UTC $3" "$4"
  elif [[ "$1 $2" == '-u +%s' ]]; then
    command date -u -d "$clock UTC" +%s
  else
    command date "$@"
  fi
}

b="$POB_HOME/backups"
pair() {
  printf '%s\n' "$1" > "$b/daily/haru-$1.sqlite.gz"
  mkdir "$b/photos/$1"
  ln "$b/daily/haru-$1.sqlite.gz" "$b/photos/$1/photo"
}
kept() {
  [[ -f "$b/daily/haru-$1.sqlite.gz" && -f "$b/photos/$1/photo" ]] &&
    cmp "$b/daily/haru-$1.sqlite.gz" "$b/photos/$1/photo" || { echo "unexpected loss: $1"; exit 1; }
}
gone() {
  [[ ! -e "$b/daily/haru-$1.sqlite.gz" && ! -e "$b/photos/$1" ]] || { echo "past deadline before next run: $1"; exit 1; }
}

timer=active
clock='2026-12-15 19:10:00'
for t in 20261201-200959 20261201-201000 20261202-090000 20261202-190959 20261202-191000 20261202-191001 20261214-191000; do
  pair "$t"
done
touch "$b/pre-restore/broken-20261202-200959.sqlite" "$b/pre-restore/broken-20261202-201000.sqlite" \
  "$b/pre-deploy/haru-20261202-200959-abc.sqlite.gz" "$b/pre-deploy/haru-20261202-201000-def.sqlite.gz" \
  "$b/daily/haru-20261202-090000.sqlite" "$b/photos/20261202-091000"
ln "$b/photos/20261202-090000/photo" "$b/photos/20261214-191000/shared"
drop_old_backups
gone 20261201-200959
kept 20261201-201000
kept 20261202-090000
[[ -f "$b/pre-restore/broken-20261202-200959.sqlite" ]]
[[ -f "$b/pre-deploy/haru-20261202-200959-abc.sqlite.gz" ]]

timer=paused
clock='2026-12-15 19:09:59'
drop_old_backups
kept 20261202-090000
kept 20261202-190959

clock='2026-12-15 19:10:00'
drop_old_backups
gone 20261201-201000
gone 20261202-090000
gone 20261202-190959
kept 20261202-191000
kept 20261202-191001
[[ ! -e "$b/pre-restore/broken-20261202-200959.sqlite" && -f "$b/pre-restore/broken-20261202-201000.sqlite" ]]
[[ ! -e "$b/pre-deploy/haru-20261202-200959-abc.sqlite.gz" && -f "$b/pre-deploy/haru-20261202-201000-def.sqlite.gz" ]]
[[ -f "$b/daily/haru-20261202-090000.sqlite" && -f "$b/photos/20261202-091000" ]]
[[ "$(cat "$b/photos/20261214-191000/shared")" == 20261202-090000 ]]

timer=active
clock='2026-12-16 03:00:00'
drop_old_backups
kept 20261202-191000

timer=paused
clock='2026-12-16 19:10:00'
drop_old_backups
gone 20261202-191000
gone 20261202-191001
clock='2027-01-01 19:10:00'
drop_old_backups
kept 20261214-191000
echo 'PASS: active, pause, resume, off-hour DB/photos, deadlines, pre-deploy/restore, last restore points'
