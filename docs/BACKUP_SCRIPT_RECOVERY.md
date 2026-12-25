# 앱을 되돌린 뒤 호스트 백업 스크립트 복구

**현재 #99 단독 배포는 보류다.** 이 절차로 DB나 사진을 복원하지 않는다. 글에서 사진을 빼거나 계정을 삭제한 뒤 DB만 복원하면 참조하는 사진이 없어 다음 백업이 실패한다. [복원 절차](OPERATIONS.md#백업과-복원) 담당이 이 문제를 해결하고 새 조합을 검증하기 전에는 격리된 합성 환경에서만 연습한다.

## 어떤 파일이 남는가

[deploy.sh](../scripts/deploy/deploy.sh)는 앱이 상태 검사를 통과하면 호스트의 `bin/`에 `scripts/deploy/*.sh`를 0755로 설치한다. [rollback.sh](../scripts/deploy/rollback.sh)는 앞 이미지와 Compose를 선택하고 live·실패 상태를 갱신한다. 호스트 스크립트, 유닛, DB와 사진은 되돌리지 않는다. 설치는 파일별로 이루어져 배포 성공 표시만으로 일곱 파일의 버전을 알 수 없다.

- [backup.sh](../scripts/deploy/backup.sh)와 [lib.sh](../scripts/deploy/lib.sh)를 한 쌍으로 취급한다. 배포 타이머도 `lib.sh`의 정리를 호출한다. 배포·복원·롤백·상태 조회가 같은 라이브러리를 읽는다.
- `deploy.sh`, `install.sh`, `restore.sh`, `rollback.sh`, `status.sh` 다섯 파일은 대상과 바이트가 같아야 한다. 하나라도 다르면 중단한다. 다른 복원 보호 조치를 덮어쓸 수 있다. `install.sh`를 다시 실행하면 유닛과 타이머까지 바뀐다.
- 앱 SHA, 설치본 출처 SHA, 목표 스크립트 SHA를 따로 기록한다. 앱 롤백 후에도 설치본이 이미 검증한 묶음과 같고 해당 앱·현 DB 스키마·사진 정책에 호환되면 그대로 둔다.

| 조합 | 판정 |
|---|---|
| `2f220aae65bec707faee8185fe489417cfd97fd0`과 `7c55bb498c1ea4ac84d8de7b282b6d3d8b727626`의 호스트 스크립트 | 일곱 파일이 동일하다. 아래 고정 해시로 합성 시험한 대상이다. 두 버전 사이에서는 스크립트를 교체할 이유가 없다. 앱 또는 운영 배포 승인과는 별개다. |
| `36486a04908b01e4372bf9330188a0c6096dc088`의 백업 묶음 또는 한 파일만 섞은 조합 | 복귀 대상으로 사용 금지. 예전 백업은 사진이 없어도 성공을 기록할 수 있다. |
| 닉네임 DB 변경, 복원 보호 반영 이후와 그 밖의 조합 | 미검증. 변경 순서대로 통합한 커밋에서 의존 파일과 스키마를 재검토하고 이 시험과 복원 시험을 다시 통과해야 한다. 해시를 현장에서 바꾸지 않는다. |

## 교체 전

1. 운영 책임자의 별도 승인과 배포 공용 잠금을 확보한다. 동시 배포, 수동 배포·복원·백업·상태 조회와 재부팅을 차단한다. 예상 앱 SHA를 실제 버전 응답과 `state/live-commit`에 대조한다. 마이그레이션 호환성, 사진 차단 유지, 마지막 정상 DB·사진 쌍과 성공 표식, 다음 정리 기한, 디스크 여유를 확인한다. 불명확하면 교체하지 않는다.
2. 승인 기록에서 설치 전후 두 묶음과 함께 검증한 앱 SHA를 확인한다. 검토한 온전한 Git 객체를 로컬 `repo`에서 읽는다. 전체 SHA와 파일별 SHA-256, 다음 명령으로 구한 묶음 해시를 별도로 보전한다. 현재 호스트에서 계산한 값만으로 승인하지 않는다. 원래 설치본도 사진 검증과 차단이 유효하다고 확인된 경우에만 복귀용으로 허용한다. 아래 명령은 검토한 체크아웃의 `scripts/deploy`에서 실행한다.

   ```bash
   set -o pipefail
   sha256sum backup.sh deploy.sh install.sh lib.sh restore.sh rollback.sh status.sh | sha256sum
   ```

3. KST 04:10 일일 실행과 만료 직전은 피한다. `systemctl show`로 두 타이머의 기존 활성·활성화 설정, 마지막·다음 시각, 두 서비스 상태를 기록한다. 승인된 점검 시간에만 `systemctl stop pob-deploy.timer pob-backup.timer`로 예약을 멈추고 이미 시작한 작업은 종료될 때까지 기다린다. 유닛을 비활성화하거나 실행 중인 서비스를 강제 종료하지 않는다. 두 타이머와 서비스가 모두 inactive이고 대기 작업이 없는지 확인한다. 스크립트가 잠금 전에 라이브러리를 읽으므로 잠금만으로는 부족하다.
4. root만 쓸 수 있는 실제 경로와 같은 파일시스템, 기존 잠금 파일과 소유권을 확인한다. 깨끗한 Bash 환경에 `POB_HOME`, `APP_SHA`(현재 앱), `FROM_SHA`와 `FROM_SET`(기존 설치본 출처와 승인된 묶음 해시), `TO_SHA`(검증한 목표)를 내보낸다. `deploy.env`·`app.env`를 복사하거나 출력하지 않는다. 다음 블록을 별도 파일로 저장해 Bash로 실행한다. `source`로 읽지 않는다.

## 검증과 교체

배포 잠금 다음에 백업 잠금을 잡는다. 둘 중 하나라도 사용 중이면 종료한다. 원본과 재교체용 파일을 먼저 확보한다. 두 파일의 이동은 각각 원자적이며 두 이동 사이에는 혼합 상태다. 따라서 검사와 복귀가 끝날 때까지 다른 실행을 허용하지 않는다.

<!-- backup-script-recovery:start -->
```bash
#!/bin/bash
set -euo pipefail
umask 077
export LC_ALL=C GIT_NO_REPLACE_OBJECTS=1
home=${POB_HOME:?}
bin=$home/bin
files=(backup.sh deploy.sh install.sh lib.sh restore.sh rollback.sh status.sh)
target_set=06e25096ef7fcfa7b13e7f631ad3db9d552017a622c44dfdd0a4df0ee51a552b

[[ $EUID == 0 && $home == /* && -d $bin && ! -L $bin ]]
[[ $APP_SHA =~ ^[0-9a-f]{40}$ && $FROM_SHA =~ ^[0-9a-f]{40}$ && $TO_SHA =~ ^[0-9a-f]{40}$ ]]
[[ $FROM_SET =~ ^[0-9a-f]{64}$ ]]
[[ $FROM_SET != 5c09a2f7ca6273da0da55eb142cb62b865d92ca6a72da114aacf1f348baa1984 ]]
exec 9>>"$home/state/deploy.lock"
flock -n 9
exec 8>>"$home/state/backup.lock"
flock -n 8
for unit in pob-{deploy,backup}.{timer,service}; do
  loaded=$(systemctl show --value -p LoadState "$unit")
  state=$(systemctl show --value -p ActiveState "$unit")
  [[ $loaded == loaded && $state == inactive ]]
done
[[ $(cat "$home/state/live-commit") == "$APP_SHA" ]]
git -C "$home/repo" cat-file -e "$TO_SHA^{commit}"
shopt -s dotglob nullglob
entries=("$bin"/*)
[[ ${#entries[@]} == ${#files[@]} ]]

manifest() (
  cd "$1" || exit 1
  for name in "${files[@]}"; do
    [[ -f $name && ! -L $name && $(stat -c %u:%g:%a:%h "$name") == 0:0:755:1 ]] || exit 1
  done
  sha256sum "${files[@]}"
)
matches() {
  manifest "$1" | cmp -s - "$2"
}

save=$(mktemp -d "$home/.backup-scripts.XXXXXXXX")
printf 'recovery=%s\n' "$save"
[[ $(stat -c %d "$save") == "$(stat -c %d "$bin")" ]]
mkdir "$save"/{before,stage,fallback}
printf '%s\n' "$APP_SHA" "$FROM_SHA" "$TO_SHA" > "$save/revisions"
manifest "$bin" > "$save/before.sha256"
for name in "${files[@]}"; do
  cp -p "$bin/$name" "$save/before/$name"
  git -C "$home/repo" cat-file blob "$TO_SHA:scripts/deploy/$name" > "$save/stage/$name"
  chmod 755 "$save/stage/$name"
  bash -n "$save/stage/$name"
done
matches "$save/before" "$save/before.sha256"
manifest "$save/stage" > "$save/target.sha256"
if [[ $(sha256sum "$save/target.sha256" | cut -d' ' -f1) != "$target_set" ]]; then
  echo 'REJECT unapproved target bundle' >&2
  exit 1
fi
if matches "$bin" "$save/target.sha256"; then
  echo 'already verified'
  exit 0
fi
if [[ $(sha256sum "$save/before.sha256" | cut -d' ' -f1) != "$FROM_SET" ]]; then
  echo 'REJECT unapproved source bundle' >&2
  exit 1
fi
for name in "${files[@]}"; do
  git -C "$home/repo" cat-file blob "$FROM_SHA:scripts/deploy/$name" | cmp - "$save/before/$name"
  case "$name" in
    backup.sh|lib.sh) cp -p "$save/before/$name" "$save/fallback/$name" ;;
    *) cmp -s "$save/stage/$name" "$save/before/$name" || { echo "REJECT dependency $name" >&2; exit 1; } ;;
  esac
done
matches "$bin" "$save/before.sha256"

revert_pair() {
  trap - EXIT
  trap '' HUP INT TERM
  if mv -T "$save/fallback/lib.sh" "$bin/lib.sh" &&
     mv -T "$save/fallback/backup.sh" "$bin/backup.sh" &&
     matches "$bin" "$save/before.sha256"; then
    echo 'original verified, timers stay stopped' >&2
    exit 1
  fi
  echo 'incomplete recovery, timers stay stopped' >&2
  exit 2
}
trap revert_pair EXIT
trap 'exit 1' HUP INT TERM
mv -T "$save/stage/lib.sh" "$bin/lib.sh"
mv -T "$save/stage/backup.sh" "$bin/backup.sh"
matches "$bin" "$save/target.sha256"
trap - EXIT HUP INT TERM
echo 'target verified, timers stay stopped'
```
<!-- backup-script-recovery:end -->

## 중단과 재개

- `recovery=` 경로 아래 `revisions`는 앱·설치본·목표 순서다. `before/`와 두 SHA-256 목록을 작업 기록과 함께 제한된 권한으로 보전한다. 성공 시 `target verified` 또는 `already verified`와 rc 0을 확인한다. 대상과 일치해도 타이머는 자동 재개되지 않는다.
- 교체 도중 실패하면 원본 쌍으로 복귀하고 일곱 파일을 대조한다. `original verified`와 rc 1은 원상 복귀만 뜻한다. `incomplete recovery`와 rc 2는 복귀 중 오류다. 사전 검사 실패도 0 이외의 코드를 내므로 메시지와 파일을 함께 확인한다. 오류 종료, 출력 누락, 강제 종료나 전원 장애 시 타이머를 재개하지 않는다. 공용 잠금과 작업 차단을 유지하고 실제 상태를 다시 확인한다. 재부팅 시 예약이 다시 시작될 수 있다.
- 불완전한 경우 동일한 잠금 순서와 중지 조건에서 `before/`를 승인된 출처·묶음 해시와 다시 대조한다. 다른 다섯 파일이 일치하고 원본도 현재 조합에서 안전할 때에만, 별도 새 임시 경로에 원본 두 파일을 `cp -p`로 준비해 위 복귀 순서대로 옮긴다. `bin/`에서 보전한 `before.sha256`의 절대 경로로 `sha256sum -c --strict`를 실행하고 소유권·권한까지 확인한다. 원본 증빙은 소비하지 않는다.
- 호환되는 묶음이 없거나 사진 누락·크기 오류·기한 초과 위험이 있으면 즉시 운영 책임자에게 알린다. 검증되지 않은 스크립트 실행, 사진 검사 우회, 보호 해제, 임의 정리·조기 삭제·기한 연장을 금한다. 정리와 백업이 중단된 시간과 다음 만료 시각을 기록하고 기한 전에 검증한 대체 묶음과 재개 승인을 확보한다. 승인 전까지 장애 상태로 추적한다.
- 재개 전 원격 main·실행 SHA와 실패 보류 표식을 확인한다. main이 바뀌면 배포 타이머가 다른 버전을 설치할 수 있다. 보류가 유지되고 검증된 호환 조합일 때만 처음에 활성인 타이머를 `systemctl start`로 원래 상태에 돌린다. 두 타이머가 원래 활성이라면 `systemctl start pob-deploy.timer` 뒤 새 설치 없이 점검이 끝나고 설치 해시가 같은지 확인하고 `systemctl start pob-backup.timer`를 실행한다. 백업 타이머는 `Persistent=true`라 누락분을 즉시 실행할 수 있다. 실행 후 서비스 결과·다음 시각·설치 파일 해시·앱 SHA를 다시 대조하고 공용 잠금을 해제한다.
- 다음 일일 실행 전에는 결과를 미확인으로 둔다. 실행 후 서비스 성공, `state/last-backup.json`의 시각 전진, DB·사진과 `backups/last-photo-pair`의 시각 일치를 확인한다. 사진 폴더가 원래 없다면 DB 참조가 0개인지 확인한다. gzip·SQLite 무결성, 외래 키, 모든 사진 참조의 파일·종류·크기, 마지막 정상 쌍 보존과 기한을 대조한다. 같은 크기의 변조는 별도 바이트 대조가 필요하다. 승인된 격리 복원 시험에서 같은 시각의 쌍과 후속 백업까지 검증한다. 운영 DB를 시험에 덮어쓰지 않는다.

## 격리 회귀 시험

일회용 Linux 환경에서 저장소 루트의 `sudo bash scripts/tests/backup-script-recovery.sh`를 실행한다. Git, Bash, Python 3, GNU 도구, flock, setpriv, SQLite CLI, gzip, rsync가 필요하다. 시험은 이 문서의 교체 블록을 그대로 추출한다. 합성 릴리스에서는 공백만 다른 두 파일로 버전을 구분해 사진 검사 동작을 유지한다. 두 번째 파일 이동과 복귀 실패도 따로 유도한다. 실제 로컬 Git·배포 및 롤백 스크립트·파일 교체·잠금·합성 SQLite와 사진을 사용한다. Docker와 서비스 상태·시각은 대역이다. 운영 타이머나 실제 앱 이미지는 바꾸지 않는다.

1. 격리한 호스트의 `lib.sh`에서 `PHOTO_DIR`을 읽는다. 이 버전은 `data/plaza-photos`, 사진 검수 버전은 `data/plaza-photos-gated`를 쓴다. 후자는 예전 위치를 끊어진 링크로 막은 상태에서 시험한다. 지정한 위치에만 정상 사진을 두고 첫 백업을 대조한다. 엉뚱한 폴더에만 같은 파일이 있는 경우, 파일 누락과 크기 오류는 모두 새 사본 발행을 막고 기존 사본과 성공 표식을 유지해야 한다.
2. 경로가 맞아도 승인된 일곱 파일과 다르면 `REJECT unapproved target bundle`로 중단한다. 시험의 기존 설치본과 의존 파일 불일치 대조군은 `b817e8d2f270e6490f7049459151c04e13957811`의 합성 입력을 기준으로 각각 고정했다. 이 두 값은 시험용 출처 대조에만 쓴다. 목표 묶음은 위 절차의 승인값 하나만 허용한다.
3. 사진 검수·복원 보호가 반영된 새 기준에서는 담당자가 사진 경로, 사본 검증과 정리, 공개 차단을 포함해 일곱 파일 전체를 독립 검토해야 한다. 승인된 커밋과 합성 입력을 기준으로 문서와 시험을 함께 갱신한다. 임시 조합이나 실행 중 얻은 해시를 승인값으로 사용하지 않는다. 최종 SHA에서 `backup-script-recovery.sh`, `backup-recovery.sh`, `backup-retention.sh` 세 시험을 수정 없이 다시 실행한다.
