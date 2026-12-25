# 운영 (OPERATIONS)

지인에게 여는 운영 서버를 VPS(리눅스, Docker)에서 늘 돌리는 방법이다. 개발 서버(`npm run dev`, 워커 워크트리)와는 기계·DB·설정이 모두 다르다. 환경변수 하나하나의 뜻과 시크릿 교체는 `docs/SELF_HOSTING_MAC_MINI.md`에 있다.

## 한눈에

```
휴대폰 브라우저 ─https─▶ Cloudflare ─터널─▶ tunnel 컨테이너 ─▶ app 컨테이너 :8080 (바깥에 연 포트 없음)
                                                                ├─ /        웹 정적 빌드 (이미지 안 /app/dist)
                                                                ├─ /api/*   API (앞의 /api를 떼고 넘김)
                                                                └─ /data    운영 폴더 data/ (SQLite, 광장 사진)
```

- 웹과 API가 한 주소다(`server/src/web.ts`). 웹 빌드는 `EXPO_PUBLIC_API_BASE_URL=/api`로 만들어 주소가 바뀌어도 다시 빌드할 필요가 없고, CORS도 쓰지 않는다.
- 웹 로그인 토큰은 브라우저의 그 주소(origin)에 묶인다. 주소를 바꾸면 웹 사용자는 새 익명 계정이 되므로 공개 주소는 오래 쓸 것으로 정한다.
- Docker compose 프로젝트 이름은 `pob`다. 같은 기계의 다른 서비스(다른 compose 프로젝트·네트워크·볼륨)와 섞이지 않고, 그쪽을 멈추거나 다시 켜지 않는다.

## 저장소에 있는 것

| 파일 | 내용 |
| --- | --- |
| `Dockerfile` | 웹(`expo export`) + 서버 번들(서버·`migrate.js`·`plaza-admin.js`) → node 24 이미지. 잠금 파일이 그대로면 `npm ci` 층을 다시 쓴다 |
| `deploy/compose.yaml` | `app`(이미지 `pob-app:<태그>`, `restart: unless-stopped`, 로그 10MB×3)과 `tunnel`(cloudflared). 열린 포트 없음 |
| `deploy/tunnel.example.yml` | 터널 설정 틀 |
| `scripts/deploy/` | `install.sh`(처음 한 번), `deploy.sh`(자동 배포), `rollback.sh`(앞 버전으로), `backup.sh`, `restore.sh`, `status.sh`, `lib.sh` |
| `scripts/tests/restore-public.sh` | 복원하는 동안과 그 뒤에 밖에서 닿지 않는지, 점검을 마친 `--open`으로만 열리는지, 백업이 맞는 쌍만 놓는지 보는 회귀 시험. Docker가 있는 리눅스에서 root로 돌린다(운영 서버에서는 돌리지 않는다). `POB_TEST_IMAGE=pob-app:<태그> scripts/tests/restore-public.sh` |

그 기계에만 맞는 값과 비밀값은 운영 폴더에만 있고 커밋하지 않는다.

## 운영 폴더 `/opt/pob`

| 자리 | 내용 |
| --- | --- |
| `deploy.env` | 설정: 저장소 주소, 브랜치, 공개 주소, cloudflared 이미지, 보관 개수, 알림 명령. 비밀값 없음 |
| `app.env` | 컨테이너 환경변수(권한 600): `JWT_SECRET`·`ADMIN_TOKEN`·`CORS_ORIGIN`·`TRUST_PROXY`·번역 설정 |
| `repo/` | GitHub 공개 저장소 체크아웃 (이미지 빌드 재료) |
| `bin/` | `scripts/deploy/*.sh` 사본. 배포가 성공하면 그 커밋의 것으로 바뀐다(공개를 닫을 줄 모르는 앞 버전의 것으로는 바꾸지 않는다). 타이머는 여기를 부른다 |
| `data/` | 컨테이너 `/data`: `haru-dungeon.sqlite`(+WAL), 광장 사진 `plaza-photos-gated/`. 그 옆 `plaza-photos`는 막아 둔 링크이고 `plaza-photos-gated.trusted-db`는 믿는 DB 파일의 표다(아래 "되돌리기"). 셋 다 손대지 않는다. 주인은 컨테이너 node 사용자(uid 1000) |
| `backups/` | `daily/`, `pre-deploy/`(최근 10개), `pre-restore/`(최근 10개), `photos/<때>/`. 모두 14일을 넘기 전에 지운다 |
| `logs/` | `deploy.log`(한 줄 요약), `deploy/<배포>.log`(단계별 전체), `backup.log` |
| `state/` | `status.json`(전체), `public/status.json`(운영 주소 `/deploy-status.json`), `compose.yaml`(지금 도는 것), `.env`(손으로 부르는 compose가 읽는 `POB_HOME`), `closed`(있으면 바깥 공개를 닫아 둔 것 — 아래 "공개를 닫고 여는 길") |
| `tunnel/` | `config.yml`, `credentials.json` (커밋 금지). 폴더째 cloudflared 컨테이너 사용자(uid 65532) 것. 공개를 닫아 둔 동안은 `config.yml`이 `config.yml.closed`다 |

권한: `/opt/pob`·`backups/`는 711(다른 사용자는 지나가기만), `app.env`·백업 파일은 600, 백업 폴더는 700. 백업·마이그레이션 확인은 컨테이너 사용자(uid 1000)로 DB를 연다 — root로 열면 DB 옆에 root 것 `-wal`·`-shm`이 생겨 앱이 DB를 못 연다.

앱 로그는 `docker compose -p pob logs app`. 다시 띄우기는 `docker compose -p pob -f /opt/pob/state/compose.yaml restart app` — 컨테이너가 죽으면 Docker가 저절로 다시 띄운다(`restart: unless-stopped`).

## 처음 설치

필요한 것(서버): docker·compose, git, sqlite3, rsync, python3, openssl, curl. root로 한다.

```bash
# 1) 터널 — Cloudflare 계정에 공개 주소의 도메인 영역이 있어야 한다. 기존 터널·cert 파일은 건드리지 않는다
cloudflared tunnel create --credentials-file <받을 곳>/credentials.json <터널 이름>
cloudflared tunnel route dns <터널 이름> <공개 주소의 호스트 이름>
#    credentials.json과 deploy/tunnel.example.yml을 채운 config.yml을 서버의 /opt/pob/tunnel/에 둔다
#    (config.yml의 tunnel:에는 credentials.json의 TunnelID — 이름으로 찾으려면 서버에 cert가 있어야 한다)

# 2) 설치 — 운영 폴더·설정·비밀값·첫 배포·타이머
git clone https://github.com/2square-korea-univ/pob.git /tmp/pob-install
POB_HOME=/opt/pob PUBLIC_URL=https://<공개 주소> /tmp/pob-install/scripts/deploy/install.sh \
  --translation-from <번역 설정 줄만 담은 파일>
```

`install.sh`는 다시 돌려도 된다. `deploy.env`·`app.env`가 있으면 그대로 두고 스크립트·타이머만 다시 쓴다. 다만 "첫 전환" 앞의 서버에서는 돌리지 않는다 — 공개를 닫지 않고 스크립트를 덮어쓴다. 번역 설정 파일은 옮긴 뒤 지운다.

## 자동 배포

`pob-deploy.timer`가 3분마다 `deploy.sh`를 부른다. main에 새 커밋이 있으면:

1. **DB 백업** — `backups/pre-deploy/`
2. **받기** — `repo/`를 그 커밋으로
3. **이미지 빌드** — `docker build -t pob-app:<커밋 12자리>`. 잠금 파일이 그대로면 의존성 층은 캐시에서 오고, Metro 변환 캐시(BuildKit 캐시 마운트)가 빌드 사이에 남아 바뀐 파일만 다시 변환한다. Expo 웹 내보내기는 @2x·@3x만 있는 그림(윤슬·장면)을 배율 없는 이름으로 부르므로, 빌드가 그 이름에 @3x(없으면 @2x)를 둔다
4. **마이그레이션** — 새 이미지로 `node dist/migrate.js` (운영 DB). 광장 사진 폴더도 여기서 막는다(아래 "되돌리기"). 막지 못하면 배포가 여기서 멈춘다. 공개를 닫을 줄 모르는 앞 스크립트가 부른 때도 아무것도 바꾸지 않고 멈춘다(아래 "첫 전환")
5. **교체** — `docker compose up -d` (그 커밋의 `deploy/compose.yaml`)
6. **상태 확인** — 컨테이너 안에서 `/api/health`가 답하고 `/version.json`이 새 커밋이어야 통과(60초 안)

실패하면:

- 1~4단계 실패: 도는 컨테이너는 그대로다.
- 6단계 실패: 직전 이미지(`state/live-tag`)와 직전 compose로 다시 띄운다. 직전 것도 안 뜨고 이번에 마이그레이션이 돌았으면 1단계 백업으로 DB까지 되돌린다. **DB까지 되돌렸거나 끝내 아무것도 안 뜨면 바깥 공개를 닫아 둔다.** 운영자가 보고 `restore.sh --open`으로 열 때까지 타이머는 새 버전도 올리지 않는다(아래 "공개를 닫고 여는 길").
- 실패한 커밋은 main이 움직일 때까지 다시 빌드하지 않는다. 고친 커밋을 머지하면 다음 확인에서 배포된다. 같은 커밋을 다시 해 보려면 `/opt/pob/bin/deploy.sh --force`.
- 성공하면 `pob-app:live` 태그를 옮기고, `pob-app` 이미지는 지금 것·직전 것과 최근 몇 개만 남긴다. 다른 서비스의 이미지·빌드 캐시는 건드리지 않는다.

**지금 버전과 실패를 보는 곳**

- 운영 주소 `/deploy-status.json` — 지금 도는 커밋과 때, 마지막 배포 시도(커밋·결과·실패 단계), 마지막 백업 때. 결과는 `succeeded`·`failed`(빌드까지 실패, 도는 버전 그대로)·`rolled-back`·`rolled-back-with-db`(공개는 닫힘)·`failed-down`(앱이 안 뜸, 공개는 닫힘)
- 운영 주소 `/version.json` — 지금 앱이 켤 때 읽은 빌드의 커밋
- 서버에서 `/opt/pob/bin/status.sh` — 위 내용 + 컨테이너·타이머 + 앱의 자세한 상태(아래 "상태 점검") + 최근 배포 로그. 그 배포의 전체 로그는 `logs/deploy/<배포>.log`
- `deploy.env`의 `NOTIFY_CMD`에 명령을 넣으면 실패 때 글 한 줄로 부른다(지금은 비어 있다)

## 첫 전환

`/opt/pob/bin/`의 스크립트가 공개를 닫을 줄 모르는 서버(2026-12-25 앞의 것)에 이 버전을 처음 올릴 때 한 번 한다. 스크립트는 배포가 성공한 뒤에야 바뀌므로, 그냥 머지하면 첫 배포를 앞 스크립트가 한다. 그 배포가 실패하면 공개를 연 채로 되돌아가고 지운 계정까지 되살아날 수 있다(아래 "연습"). 그래서 **앞 스크립트로는 올라가지 않는다**: 새 버전의 마이그레이션이 DB와 사진을 건드리기 전에 멈추고 결과가 `failed`(`migrate`)로 남는다. 도는 버전과 공개는 그대로다.

**머지하기 전에** 서버에서 root로 1과 2를 한다. 닫혀 있는 시간은 2부터 4까지이고, 대부분 이미지 빌드다.

```bash
# 1) 검토를 마친 커밋의 스크립트만 옆에 꺼내 맞춰 본다. 도는 것은 그대로다. "같음"이 나와야 다음으로 간다
SHA=<검토를 마친 커밋의 전체 SHA>
git -C /opt/pob/repo fetch --quiet origin "$SHA"
mkdir /opt/pob/bin.next && git -C /opt/pob/repo archive "$SHA:scripts/deploy" | tar -x --no-same-permissions -C /opt/pob/bin.next
diff <(git -C /opt/pob/repo ls-tree "$SHA:scripts/deploy" | awk '{print $3, $4}') \
  <(cd /opt/pob/bin.next && for f in *; do echo "$(git hash-object "$f") $f"; done) && echo 같음
```

```bash
# 2) 공개를 닫고, 원래 스크립트를 bin.before로 남기고 바꾼 뒤, DB와 사진을 백업한다
/opt/pob/bin.next/restore.sh --close "첫 전환" && mv -T /opt/pob/bin /opt/pob/bin.before && mv -T /opt/pob/bin.next /opt/pob/bin \
  && /opt/pob/bin/backup.sh
```

이제 머지한다. 닫혀 있으므로 타이머는 올리지 않는다.

```bash
# 3) 확인한 커밋만 올린다. 앱만 안에서 바뀐다. 올라갔을 때만 점검한다. "열 수 있어요"가 나오고 점검에 나온 버전이 그 커밋이어야 4로 간다
#    끝 코드로 판단하지 않는다 — 실패하면 마지막 시도를 보여 주고 0으로 끝난다
/opt/pob/bin/deploy.sh --force --ref <main에 들어간 커밋의 전체 SHA> && /opt/pob/bin/restore.sh --check \
  || cat /opt/pob/state/last-attempt.json
```

```bash
# 4) 사진과 신고를 보고 정한 뒤(plaza queue) 연다. 여는 명령이 백업을 새로 뜨므로 그 결정까지 백업에 든다
/opt/pob/bin/restore.sh --open
```

2의 `공개를 닫았어요`가 나온 뒤로는 어디서 끊기거나 서버가 다시 켜져도 닫힌 채다. 그 말이 나오기 전에 끊겼으면 아직 열려 있을 수 있으니 같은 줄을 다시 한다.

| 멈춘 곳 | 그때 | 이어 하기 | 그만두고 돌아가기 |
| --- | --- | --- | --- |
| 1 | 아무것도 안 바뀜 | `bin.next`를 지우고 다시 | `bin.next`를 지운다 |
| 2에서 `bin`이 없음 | 닫힘. 타이머와 백업도 돌지 않는다 | `mv -T /opt/pob/bin.next /opt/pob/bin`부터 | `/opt/pob/bin.next/restore.sh --open`으로 연 뒤 `mv -T /opt/pob/bin.before /opt/pob/bin` |
| 2가 끝남, 3에서 `failed` | 닫힘. 앞 버전이 안에서 돈다. DB와 사진은 그대로 | 고친 커밋으로 3부터 | `restore.sh --open`으로 앞 버전을 그대로 연다. 원래 스크립트로도 돌아가려면 그 뒤에 `mv -T /opt/pob/bin /opt/pob/bin.next && mv -T /opt/pob/bin.before /opt/pob/bin` |
| 3에서 `rolled-back` | 닫힘. 앞 버전이 안에서 돈다. DB는 새 모양이고 사진은 막혀 있다 | 고친 커밋으로 3부터 | `restore.sh --open`. 사진은 고친 버전이 올라갈 때까지 안 보인다. **스크립트는 새것을 둔다** |
| 3에서 `rolled-back-with-db` | 닫힘. 앞 버전이 배포 전 DB로 안에서 돈다. 되돌리기 직전 DB는 `backups/pre-restore/`에 있다 | 고친 커밋으로 3부터 | `restore.sh --open`. 사진과 스크립트는 위와 같다 |
| 3에서 `failed-down` | 닫힘. 앱이 안 뜬다. 까닭을 고치면 저절로 뜰 수 있지만 닫힌 채다 | 고친 커밋으로 3부터 | 까닭을 고치거나 `restore.sh $(cat /opt/pob/state/pre-deploy-backup)`으로 앞 버전을 띄운 뒤 `restore.sh --open` |

- **마이그레이션이 돈 뒤에는 원래 스크립트로 돌아가지 않는다.** 앞 `backup.sh`는 옮긴 사진 자리를 몰라서 사진 없이 뜨고도 성공으로 적는다. 돌았는지는 `ls -l /opt/pob/data/plaza-photos`가 링크인지로 안다.
- `git revert`를 머지해 앞 버전을 다시 올려도 스크립트는 바뀌지 않는다. 배포 로그에 `스크립트는 지금 것을 그대로 둠`이 남는다.
- 열고 하루가 지나 매일 백업까지 확인하면 `bin.before`는 지워도 된다.

## 백업과 복원

`pob-backup.timer`가 매일 04:10(KST) `backup.sh`를 부른다. 운영 DB를 온라인 백업 API로 떠서 한 파일로 접고, 무결성 검사를 하고, 사본에 남은 지운 글자를 비운 뒤(VACUUM) gzip으로 둔다. 광장 사진은 바뀌지 않은 파일을 전날 것과 하드링크로 묶어 날짜 폴더로 둔다.

**둘이 맞을 때만 백업이다.** 먼저 `backups/tmp/`에 모아, 사본 DB의 사진 줄마다 사본 폴더에 크기가 같은 보통 파일이 있는지 본다. 모두 맞으면 제자리로 옮기고 표식 둘을 적는다: 마지막 정상 쌍의 때(`backups/last-photo-pair`)와 성공(`state/last-backup.json`). 하나라도 모자라거나 복사가 실패하면 끝 코드 1이고, **앞의 정상 쌍과 두 표식은 그대로다.** 30시간이 지나면 상태 점검의 `backup`이 걸린다. 까닭은 `logs/backup.log`에 있고, 모자란 사진은 `restore.sh --photos`로 채우거나 `plaza photo-no <사진>`으로 내린다.

**백업은 14일을 넘기지 않는다**(처리방침의 "백업에 최대 14일"). 치우기(`lib.sh`의 `drop_old_backups`)는 배포 타이머가 3분마다, 매일 백업이 맨 앞에서 부르고, 파일 이름의 때로 나이를 잰다(이름에 때가 없는 파일은 고친 때로). 만든 지 13일 23시간이 지나면 지운다. 배포 타이머를 멈춰 두면 하루 한 번 04:10에만 치운다. 그래서 그동안은 매일 백업의 DB와 사진 가운데 다음 04:10 전에 14일이 차는 것을 이번에 지우고(딱 04:10에 차는 것은 그때 지운다), 배포·복원 직전 백업은 12일 23시간에 지운다. 백업이 실패해도 치우기는 돈다. 치우기가 안 되면 매일 백업도 실패로 끝나 알린다. 예외는 하나다: 가장 새 DB 백업 하나와 **마지막 정상 쌍**(표식이 가리키고 지금도 맞는 매일 백업의 DB와 사진)은 나이와 상관없이 남긴다. 더 새 배포 전 DB가 있어도 쌍의 한쪽만 지우지 않는다. 다음 백업이 되면 표식이 새 쌍으로 옮겨 가고 옛 쌍은 그다음 치우기에서 지운다. **그렇게 오래 남은 백업은 저절로 믿지 않는다** — 아래 "믿을 수 있는 백업".

**맞는 쌍이 하나도 없으면** 남은 사진이라도 잃지 않게 사진 폴더 하나를 대신 남긴다: 이름이 때인 진짜 폴더 가운데, 가장 새 DB에 적힌 사진이 한 장이라도 온전히 든 가장 새것. 메모 폴더, 빈 폴더, 잘린 사진, 링크는 세지 않는다. 그 DB를 읽지 못하면 고를 수 없으니 사진이 든 폴더를 모두 남긴다. **이것은 정상 백업이 아니다** — 표식도, 복원도, 공개를 여는 점검도 이것을 믿지 않는다. 새 쌍이 생기면 다음 치우기부터 보통대로 지운다.

14일을 지키는 것은 치우기가 제때 돌 때다. 아래 때에는 넘는다.

| 넘는 때 | 얼마나 | 할 일 |
| --- | --- | --- |
| 배포 타이머를 멈춘 동안 04:10 백업이 늦거나 빠짐 | 늦은 만큼. 하루를 빼먹으면 하루 | `backup.sh`를 손으로 부른다. 치우기부터 한다 |
| 배포 타이머를 멈추고 바로 치우지 않음 | 다음 04:10까지, 길면 23시간 | 멈출 때 치우기를 함께 부른다(아래 "되돌리기"의 명령) |
| 백업이 내리 안 되어 정상 쌍이 하나뿐이거나 없음 | 새 쌍이 생길 때까지. 끝이 없다 | 아래 "백업이 내리 안 될 때" |

**백업이 내리 안 될 때.** 30시간이 지나면 상태 점검의 `backup`이 걸리고 `/api/status`가 503이 된다. 바깥으로 알림은 가지 않으니(`NOTIFY_CMD`가 비어 있다) 하루에 한 번 본다.

1. `cat /opt/pob/backups/last-photo-pair`가 마지막 정상 쌍의 때(UTC)다. 지금도 맞는지는 `POB_HOME=/opt/pob bash -c '. /opt/pob/bin/lib.sh; photo_snapshot latest'`로 본다 — 아무것도 안 나오면 정상 쌍이 없다. 14일이 되기 전에 2와 3을 마친다.
2. `/opt/pob/logs/backup.log`의 까닭을 고치고 `/opt/pob/bin/backup.sh`를 부른다. 끝 코드가 0이고 1의 때가 바뀌어야 새 쌍이 생긴 것이다.
3. `POB_HOME=/opt/pob bash -c '. /opt/pob/bin/lib.sh; drop_old_backups' && echo 치움`. 기한이 된 옛 쌍을 지운다. 아직 남아 있으면 기한 전이고, 그 뒤의 치우기가 지운다.

14일 안에 못 고쳐도 **옛 쌍을 손으로 지우지 않는다.** 하나뿐인 복원 사본이다. 처리방침의 기간을 넘기게 되므로 넘기 전에 오너에게 알리고 정한다.

지운 글자를 빼고 뜨는 것은 POB-45가 운영에 올라간 뒤부터다. 그 배포의 직전 백업까지는 옛 스크립트가 떠서 전에 지운 글자가 들어 있을 수 있고, 올린 날부터 14일 뒤면 모두 지워진다.

### 복원하기

```bash
/opt/pob/bin/restore.sh /opt/pob/backups/daily/haru-<때>.sqlite.gz [/opt/pob/backups/photos/<같은 날 때>]
/opt/pob/bin/restore.sh --close [까닭]                            # DB는 두고 공개만 닫는다. 앱은 안에서 계속 돈다
/opt/pob/bin/restore.sh --check                                   # 공개를 다시 열어도 되는지 본다 (열지는 않는다)
/opt/pob/bin/restore.sh --open                                    # 같은 것을 보고, 모두 맞을 때만 연다
/opt/pob/bin/restore.sh --photos [/opt/pob/backups/photos/<때>]   # DB는 두고 없는 사진 파일만 채운다
/opt/pob/bin/restore.sh --incomplete <첫 줄과 같음>                # 모자란 채로라도 되돌려야 할 때만 (아래 표)
```

**복원을 시작하면 바깥 공개를 닫고, 끝나도 저절로 열지 않는다.** 차례는 이렇다: 백업 파일과 폴더를 본다 → 공개를 닫고 앱을 멈춘다 → 지금 DB와 사진을 `backups/pre-restore/`로 떠 둔다 → 백업을 푼 **준비본**에 지금까지의 상태를 옮기고 없는 사진 파일을 채운다 → 빠진 것이 없을 때만 DB를 바꾼다 → 앱을 안에서만 닿게 켠다 → 운영자가 `--check`로 보고 `--open`으로 연다. 배포와 겹치지 않고, 시작하면 SSH가 끊겨도 끝까지 간다.

| 끝 코드 | DB | 바깥 공개 | 할 일 |
| --- | --- | --- | --- |
| 0 끝남 | 백업 것으로 | 닫힘 | `--check` → `--open` |
| 1 멈춤 | **그대로** | 닫힘 | 까닭을 고치고 같은 명령을 다시(아래 표). 그만두려면 `--open`. DB를 바꾼 뒤 앱만 안 뜬 때도 1인데, 그때는 `복원했는데 앱이 안 떠요`가 나온다 |
| 4 모자란 채 복원 | 백업 것으로 | 닫힘 | **끝난 복원이 아니다.** 아래 표의 할 일을 마치고 `--open --incomplete` |
| 2 시작하지 않음 | 그대로 | **그대로** | 경로나 백업 파일이 틀렸거나 배포가 도는 중이다. 고치고 다시 |

도중에 죽어도(서버가 꺼짐, 프로세스가 끊김) 공개는 닫힌 채다.

### 공개를 닫고 여는 길

밖에서 앱에 닿는 길은 터널 하나다. 닫는다는 것은 `state/closed`를 적고, 터널 설정을 `tunnel/config.yml.closed`로 치우고, 터널 컨테이너를 멈추는 것이다. 설정이 없으면 cloudflared는 켜져도 바로 끝난다. 그래서 서버를 다시 켜거나, `docker compose up`을 하거나, Docker가 컨테이너를 되살리거나, 배포 타이머가 돌아도 열리지 않는다. 앱은 떠 있으면 안에서만 닿는다(`docker compose exec`, `status.sh`).

- 닫히는 때: 운영자가 `restore.sh --close`를 부른 때, 복원을 시작한 때(위 표의 0·1·4, 도중에 죽은 때), 배포가 스스로 DB까지 되돌린 때, 배포나 `rollback.sh`에서 어느 버전도 안 뜬 때.
- 닫힌 동안 배포 타이머는 새 버전을 올리지 않는다(닫다가 끊겼으면 마저 닫는다). `deploy.sh --force`와 `rollback.sh`는 앱만 바꾸고 공개는 닫아 둔다. 매일 백업은 그대로 돈다.
- 닫혀 있는지는 `status.sh` 맨 위 줄에 나온다. 밖에서는 530이나 오류 화면만 보인다.

`--open`이 보는 것은 모두 맞아야 한다: 모자란 채 놓인 DB가 아님, 앱이 다시 켜지고 적어 둔 버전임, DB 무결성, 사진 줄마다 파일이 있음, 그 자리에서 새로 뜬 백업이 DB와 사진까지 맞음(이번에 부른 백업이 0으로 끝나고 앞의 것과 다른 쌍을 놓았을 때만), 지운 계정·사진·글과 내린 사진이 남아 있지 않음. `--check`는 같은 것을 보기만 한다. 끝에 나오는 **사람이 볼 것**(확인 전 사진, 복원으로 숨긴 글과 카드, 처리 전 신고)은 막지 않으니 `plaza queue`로 직접 보고 연다.

`걸림  새 백업이 되지 않아요`가 나오면 닫힌 채고 앞의 백업도 그대로다. 바로 위에 까닭이 나온다. `같은 시각의 백업이 이미 있어요`면 그냥 다시 부르고, 아니면 고친 뒤 다시 부른다.

| `status.sh`의 단계 | 뜻 | 여는 길 |
| --- | --- | --- |
| `done` | 복원이나 배포의 DB 되돌리기가 끝났다 | `--check` → `--open` |
| `stopped` | 복원이 멈췄다. DB는 그대로 | 고치고 같은 복원 명령을 다시. 복원을 그만두면 `--open` |
| `incomplete` | 모자란 채 복원했다 | 할 일을 마치고 `--open --incomplete` |
| `restoring` | 도중에 죽었다 | 같은 복원 명령을 다시. DB를 바꾸기 전에 죽었으면 `--open`으로 그만둘 수 있고, 바꾼 뒤면 다시 하기 전에는 `--incomplete`로도 열리지 않는다 |
| `manual` | 운영자가 닫았다. DB는 그대로 | `--check` → `--open` |
| `failed` | 배포나 되돌리기에서 앱이 안 떴다 | 앱을 살린 뒤(`rollback.sh <커밋>`, 고친 커밋으로 `deploy.sh --force`, 배포 전 DB로 복원) `--open` |

터널 설정을 손으로 옮기거나 `state/closed`를 지워서 열지 않는다. 점검을 건너뛰게 된다.

### 믿을 수 있는 백업

**이 백업 뒤에 지운 계정과 광장 사진은 되살아나지 않는다** (2026-12-25). DB만 복원해도, 사진 폴더까지 줘도, 다른 백업으로 이어서 복원해도, 배포가 스스로 되돌려도 같다. 계정·광장 사진·기록·공유 카드의 줄이 빠질 때마다 DB가 다음 순번으로 `gone_marks`에 적고(트리거, `server/src/db/goneMarks.ts`), `restore.sh`가 그것으로 준비본에서 뺀다. 앱에서 지운 것, 운영자가 지운 것, 앞 버전 서버에서 지운 것을 가리지 않는다.

- **적는 것**: 순번, 종류, 지운 때(시간까지만). 계정과 사진만 번호의 앞 18자를 함께 적는다. 기록과 카드는 번호 없이 그런 일이 있었다는 것만 적는다.
- **두는 기간**: 13일 23시간. 앱이 켜질 때와 한 시간마다, 그리고 다음에 누가 계정이나 사진을 지울 때(앞 버전이 도는 동안에도) 치운다. 매일·배포 전·복원 전 백업 파일에는 싣지 않는다.
- **믿는 조건**: 백업과 지금 DB의 계보(`origin` 줄)가 같고, 백업을 뜬 뒤의 순번이 하나도 비지 않고 남아 있어야 한다. 표식은 기한이 지나면 치우므로, **백업을 뜬 뒤에 지운 것 가운데 하나라도 14일이 지났으면 그 백업은 멈춘다.** 날짜는 보지 않는다 — 백업이 기간보다 오래 남았거나, 치우기가 늦었거나, 시계가 틀렸어도 같은 조건으로 가린다. 그동안 지운 것이 없었으면 오래된 백업도 된다.

| 백업 뒤에 한 일 | 복원하면 |
| --- | --- |
| 계정 지우기, 글에서 사진 빼기 | 빼고 복원한다 |
| 고친 글, 내린 사진, 숨긴 글, 지운 글, 정지, 마감, 신고와 처리 기록 | 지금 것으로 옮긴다("준비본에 지금까지의 상태를 옮김: …") |
| 지운 계정의 닉네임 묶음 | 원래 기한(지운 날부터 30일) 그대로 옮긴다. 닉네임이 생기기 전(마이그레이션 0020 앞) 백업이면 옮길 표가 없어 **멈춘다** |
| **기록 지우기, 공유 카드 내리기** | 어느 것인지 골라 빼지 못하므로, 그 뒤 한 번이라도 있었고 백업에만 있는 기록이나 카드가 있으면 **멈춘다**. 하나씩 가려 복원하는 일은 POB-53 |
| 나이 구간, 차단, 카카오 연결 해제, 계획, 응원, 바꾼 닉네임 | **백업 때로 돌아간다.** 멈추지 않으니 열기 전에 알고 있어야 한다 |

- 지금 DB에 없는 글은 그 사이에 숨겼는지 알 수 없어 숨긴 채로 돌아온다. `plaza queue`에서 보고 `plaza restore <글>`로 되살린다.
- 확인한 사진은 그대로 보인다. 다만 "확인했던 광장 사진은 모두 다시 확인해야 보여요"가 나왔으면 전부 확인 전으로 돌아간 것이다. `plaza queue`에서 다시 확인한다.
- **복원은 `restore.sh`로만 한다.** `cp`나 sqlite의 `.restore`로 DB 파일을 덮어쓰면 공개도 닫히지 않고, 지운 것과 결정이 옮겨지지 않고, 앱이 바뀐 것을 알아채지 못해 내린 사진이 열릴 수 있다. 이미 그랬으면 앱을 멈추고 `/opt/pob/data/plaza-photos-gated.trusted-db`를 지운 뒤 켠다. 확인했던 사진이 모두 확인 전으로 돌아간다.
- 백업을 잘못 골랐으면 `restore.sh backups/pre-restore/haru-<때>.sqlite.gz backups/pre-restore/haru-<때>-photos`로 되돌린다. 그 사이에 한 일은 남고, 잘못 고른 백업에 없던 글은 위처럼 숨은 채로, 사진은 확인 전으로 돌아온다. 그 사이 누가 기록을 지웠으면 여기서도 멈춘다.

**사진 파일**은 복원할 DB에 줄이 있는데 파일이 없거나 크기가 다른 것만 채운다. 준 폴더, 남은 `backups/photos/`, `backups/pre-restore/`의 사진 순으로 찾으므로 폴더를 주지 않아도 된다. 있는 파일도 백업도 지우지 않고, 파일이 없다고 줄을 지우지도 않는다. 줄이 없는 사진은 앱이 켜지며 치운다. 사진이 하나도 없는 DB면 폴더가 비었거나 없어도 정상이다.

### 멈췄을 때

| 나온 말 | 뜻 | 이어 하는 법 |
| --- | --- | --- |
| `이 백업의 사진이 한 장도 없는 폴더예요` (2) | 준 폴더가 다른 것이다 | 경로를 고치거나 폴더를 뺀다 |
| `배포나 복원이 도는 중이에요` (2) | 60초 안에 끝나지 않았다 | `logs/deploy.log`를 보고 끝난 뒤 다시 |
| `터널이나 앱을 멈추지 못했어요` | Docker가 답하지 않는다. DB는 건드리지 않았다 | `docker compose -p pob ps`로 보고 멈춘 뒤 다시 |
| `지금 DB에 사진이 …장 있는데 폴더에는 … 한 장도 없어요`, `사진 폴더가 없어요`, `… 읽지 못해요`, `… 쓰지 못해요` | `data/plaza-photos-gated`가 이상하다(마운트가 빠짐, 소유자가 다름, 디스크가 참) | 마운트·소유자(1000)·디스크를 고치고 같은 명령을 다시. 폴더가 맞는데 사진이 정말 모두 없어졌으면 `restore.sh --photos`로 채우고 다시. `--incomplete`로도 넘어가지 않는다 |
| `어디에도 없음 N: <사진>` | 폴더는 맞고 그 사진만 백업에도 없다 | 파일을 찾아 그 폴더를 준다. 못 찾으면 `plaza photo-no <사진>`으로 내리고 다시. 둘 다 안 되면 `--incomplete` — 그 사진은 확인 전으로 남아 아무에게도 안 보이고, 매일 백업도 `--open`도 채우거나(`--photos`) 내릴 때까지 되지 않는다 |
| `이 백업 뒤에 지운 계정이나 사진을 다 알 수 없어요` | 위 "믿는 조건"에 못 미친다: 표식을 이미 치웠거나, 표식이 생기기 전의 백업이거나, 지금 DB가 `--incomplete`로 놓인 것이거나, 지금 DB가 백업보다 옛것이다. `지금 DB가 앱이 쓰던 파일이 아니라서`가 붙으면 누가 DB 파일을 바꿔 놓은 것이다 | 더 새 백업을 고른다. 없으면 아래처럼 어떤 계정인지 보고 `--incomplete` |
| `지웠을 수 있는 기록이나 내렸을 수 있는 공유 카드가 되살아나거나, 지운 계정의 닉네임 묶음이 풀려요` | 계정과 사진은 빠짐없이 안다. 위 표에서 멈추는 두 가지다. 수는 "준비본에 …" 줄에 나온다 | 더 새 백업을 고른다. 없으면 아래처럼 무엇인지 보고 `--incomplete` — 그 카드는 숨고, 그 기록은 쓴 사람의 일지에 다시 나타난다 |
| `지금 DB를 읽지 못해 …` | 지금 DB가 깨졌거나 없다 | 디스크가 찬 것이면 비우고 다시. 정말 깨졌으면 가장 새 백업으로 `--incomplete`. 깨진 파일은 `backups/pre-restore/broken-<때>.sqlite`로 옮겨진다. DB가 아예 없으면 앱도 켜지 않는다(빈 DB로 시작해 버린다) |

`--incomplete`는 백업 뒤에 지운 것이 되살아날 수 있다는 뜻이다. 계정까지 모를 때는 지금 DB에 없는 글과 카드가 모두 숨고, 사진은 모두 확인 전으로 돌아가고, 계보가 새로 시작된다. 지금 DB를 읽을 수 있으면 먼저 무엇인지 본다. 번호와 때만 나온다:

```bash
cd /opt/pob/backups/tmp && gunzip -c <고른 백업> > pick.sqlite && chown 1000:1000 pick.sqlite
HOME=/tmp setpriv --reuid=1000 --regid=1000 --clear-groups sqlite3 pick.sqlite \
  "ATTACH '/opt/pob/data/haru-dungeon.sqlite' AS now;
   SELECT '계정', id, created_at FROM users WHERE id NOT IN (SELECT id FROM now.users);
   SELECT '기록', id, created_at FROM entries WHERE id NOT IN (SELECT id FROM now.entries);
   SELECT '카드', id, created_at FROM feed_posts WHERE adventure_id IS NOT NULL AND id NOT IN (SELECT id FROM now.feed_posts);"
rm -f pick.sqlite*
docker compose -p pob -f /opt/pob/state/compose.yaml exec app node dist/account-admin.js delete <계정 번호> --yes   # 복원한 뒤, 열기 전에
```

지운 것으로 확인한 계정은 위 명령으로 하나씩 지운다. 기록 하나를 지우거나 숨긴 카드를 되돌리는 운영자 명령은 아직 없다(POB-53). 숨은 카드는 쓴 사람이 내렸다 다시 올리면 보인다.

배포가 스스로 하는 DB 되돌리기도 같은 `restore.sh`를 부른다. 여기서 멈추면 배포 결과는 `failed-down`이고 까닭은 그 배포의 로그에 있다. 앱이 꺼져 있으니 표대로 고친 뒤 `restore.sh $(cat /opt/pob/state/pre-deploy-backup)`을 손으로 부른다.

캐릭터 그림은 백업에 없다. 복원한 DB에 줄이 없는 그림 폴더는 앱이 `<열쇠>.gone`으로 옮겨 하루 두었다가 지운다. 백업을 잘못 골랐으면 **하루 안에** `backups/pre-restore/`의 것으로 다시 복원한다 — 그림이 저절로 돌아온다.

### 이 절차가 막지 못하는 것

- 닫기를 시작한 바로 그 순간(표시를 적고 터널이 멈추기 전)에 죽으면, 배포 타이머가 다음 번(3분 안)에 마저 닫는다. "첫 전환"에서 스크립트를 바꾸기 전이면 앞 타이머라 마저 닫지 않으니 `--close`를 다시 한다. 그동안 DB는 바뀌지 않은 것이다.
- 운영자가 `cp`로 DB를 제자리에서 덮어쓰면 알아채지 못한다(위).
- 치우기가 제때 돌지 못하거나 정상 쌍이 하나뿐이거나 없으면 백업이 14일을 넘는다(위 "백업과 복원"의 표).
- 정상 쌍이 하나도 없고 남은 사진이 여러 폴더에 나뉘어 있으면, 가장 새 폴더 하나만 남고 나머지는 기한에 지운다. 기한이 되기 전에 위 "백업이 내리 안 될 때"대로 새 쌍을 만든다.
- 지운 표식은 DB에서 치운 뒤에도 WAL이 비워질 때까지 파일에 남을 수 있다. 깨진 DB를 옮겨 둔 `pre-restore/broken-<때>.sqlite`에는 표식이 든 채 최대 14일 남는다.

**바깥 보관**: 오너 결정으로 VPS 안에만 둔다(2026-12-10). VPS 디스크나 계정을 잃으면 같이 잃는다. 나중에 바깥에 두기로 하면 가장 단순한 방법은 오너의 맥에서 하루 한 번 받아 오는 것이다:

```bash
rsync -a --delete root@<VPS>:/opt/pob/backups/daily/ ~/<보관 폴더>/pob-backups/daily/
```

## 상태 점검

앱이 1분마다 스스로 살핀다(`server/src/ops/operations.ts`). 바깥으로 알리지는 않는다.

| 어디서 | 무엇을 | 누구에게 |
| --- | --- | --- |
| `<공개 주소>/api/health` | 앱이 떴는지만. 배포의 상태 확인이 쓴다 | 모두 |
| `<공개 주소>/api/status` | 손볼 것이 있는지만. 없으면 200, 있으면 503 `{ ok, checkedAt }` | 모두 |
| 서버에서 `/opt/pob/bin/status.sh` | 배포·컨테이너·타이머 + 앱의 자세한 상태(`/api/admin/status`) | 운영자. 터널을 거친 요청은 404 |

자세한 상태의 `issues`가 비어 있어야 정상이다.

| `issues` | 걸리는 때 |
| --- | --- |
| `server_errors` | 10분 동안 5xx가 3건 이상이면서 요청의 5% 이상. 응답 뒤에 이어서 채우는 일의 실패도 센다. 503(셀카 마감)은 세지 않는다 |
| `ai_openai_story` · `ai_jev_stats` · `ai_openai_stats` · `ai_openai_image` | 잔액 소진·키 거절은 한 번에. 그 밖의 실패는 내리 3번, 또는 한 시간에 5번이면서 네 번에 한 번 이상 |
| `budget` | 오늘 OpenAI 비용이 하루 상한에 닿음. 자정에 풀린다 |
| `disk` | 여유가 5GiB 아래 |
| `backup` | 마지막 백업이 30시간보다 오래됨 |
| `deploy` | 마지막 배포가 실패했거나 되돌렸음 |
| `deploy_check` · `deploy_status` | 배포 확인이 한 시간 넘게 멈췄거나 저장소를 못 받음 · 상태 파일을 못 읽음 |
| `database` | DB가 답하지 않음 |
| `residue` | 지운 글자를 DB 파일에서 비우지 못하고 있음(마지막이 오류였거나 26시간 넘게 못 함) |
| `plaza_waiting` | 광장 신고나 확인 전 사진이 24시간 넘게 처리를 기다림 |
| `plaza_files` | 내렸거나 지운 광장 사진의 파일을 못 지웠음. 사진은 이미 아무에게도 안 열린다 |

- `ai_*`는 다음 호출이 성공하면 풀린다. 한 시간에 여러 번 실패해서 걸린 것은 한 시간이 지나거나 실패 비율이 내려가야 풀린다. 하루 지난 호출은 보지 않는다. AI가 그 글이나 사진을 거절한 것(`refused`·`rejected`)은 개수만 센다.
- 바뀐 순간은 앱 로그에 `[ops] 상태 실패: …`·`[ops] 상태 회복`으로, 그리고 `data/ops-incidents.jsonl`에 최근 200건이 남는다. 앱 로그는 배포마다 컨테이너와 함께 사라지지만 이 파일은 남는다.
- 5xx와 AI 호출은 앱을 다시 켜면 0부터 센다. 그래서 앱이 돌다가 오류로 죽으면 사건 파일에 `crash`를 남긴다(켜지다 죽거나 메모리가 모자라 죽은 것은 남지 않는다. `docker ps`의 Up 시각을 본다). 비용·디스크·백업·배포는 다시 켜도 이어진다.
- `plaza`는 처리를 기다리는 글·사람·광고의 수와 가장 오래된 시각이다.
- `ai`는 부른 곳마다 지난 한 시간 호출 수와 실패 종류, `records24h`는 지난 하루 기록이 어느 길로 만들어졌는지(`openai`·`library`·`mock`)의 개수다.
- 상태와 로그에는 기록 원문·닉네임·토큰·사용자 id가 없다. 오류는 종류와 코드 위치만, 요청은 라우트 모양(`/adventures/:id`)만 찍는다(`server/src/ops/safeLog.ts`, 시험 `operations.test.ts`). 새 로그를 넣을 때 오류의 `message`를 찍지 않는다 — DB 오류에는 기록 원문이 그대로 들어 있다.

## 장애 대응 순서

**1. 본다.** `<공개 주소>/api/status`를 연다.

- 답이 200이나 503이면 앱은 떠 있다. 서버에서 `/opt/pob/bin/status.sh`를 돌려 `issues`를 읽고 2번으로.
- 답이 없거나 502·530이면 앱이나 터널이 죽었다(530은 터널). 먼저 `status.sh`를 본다. 맨 위에 `바깥 공개가 닫혀 있어요`가 나오면 고장이 아니라 닫아 둔 것이다 — 터널을 다시 켜도 열리지 않으니 위 "공개를 닫고 여는 길"대로 한다. 아니면 어느 쪽인지 보고, 로그를 떠 둔 뒤 그쪽만 다시 켠다. 그래도 안 뜨면 3번.

```bash
docker compose -p pob ps                                   # app·tunnel이 Up인지
docker logs pob-app-1 > /opt/pob/logs/app-$(date -u +%Y%m%d-%H%M%S).log 2>&1   # 컨테이너를 새로 만들면 사라진다
docker compose -p pob -f /opt/pob/state/compose.yaml restart app               # 또는 restart tunnel
```

**2. 언제부터인지 본다.** `status.sh`의 `incidents`(최근 20건)와 최근 배포 시각을 견준다. 배포 직후부터면 3번, 아니면 4번.

**3. 방금 배포가 원인이면 되돌린다.** `/opt/pob/bin/rollback.sh`(아래 "되돌리기"). 새 버전이 아예 안 뜬 것이면 배포가 이미 스스로 되돌렸다.

**4. 아니면 그것만 끈다.** `/opt/pob/app.env`를 고치고 앱 컨테이너를 다시 만든다(아래 "번역 바꾸기"의 명령). 기록·일지·계획·캐릭터는 그대로 된다.

| 보이는 것 | 끄거나 할 일 |
| --- | --- |
| 친구·파티·보호자 화면이 말썽 | `FEATURE_SOCIAL`·`FEATURE_PARTY`·`FEATURE_GUARDIAN`을 `off`로 (`docs/FEATURES.md`) |
| `server_errors` | 앱 로그의 `[api]`(요청)·`[late]`(응답 뒤 채우기) 줄이 어느 코드에서 났는지 말해 준다. 한 기능이면 그것을 끄고, 여러 곳이면 3번 |
| `ai_openai_*`, `budget` | 그대로 둬도 기록은 번역 묶음·키워드 엔진으로 저장된다. `last.failure`가 `quota`면 OpenAI 대시보드의 잔액과 월 한도, `auth`면 키(지금 키는 2027-01-03쯤 만료)를 새로 만들어 `OPENAI_API_KEY`를 바꾼다. 느려서 끄려면 이야기는 `LLM_PROVIDER=library`, 능력치는 `STAT_DECIDER=keyword`, 그림은 `AVATAR_SELFIE=off` |
| `ai_jev_stats` | 그대로 둬도 OpenAI가 능력치를 정한다. `quota`면 Treg 잔액, `auth`면 `TREG_TOKEN`. 끄려면 `JEV_PROVIDER=off` |
| 셀카 캐릭터가 말썽 | `AVATAR_SELFIE=off`. 색 고르기는 남는다 |
| `disk` | `du -xsh /opt/pob/* /var/lib/docker`로 큰 곳을 찾는다. `docker system prune`은 쓰지 않는다. 같은 기계의 다른 서비스 것까지 지운다 |
| `backup` | 위 "백업이 내리 안 될 때". 마지막 정상 쌍이 14일이 되기 전에 새 백업을 만든다 |
| `deploy` | `failedStep`과 `logs/deploy/<배포>.log`를 보고 고친 커밋을 머지한다. 그때까지 앞 버전이 돈다. 결과가 `failed-down`이면 도는 버전이 없고 공개도 닫혀 있으니 `rollback.sh <커밋>`부터, 앱이 뜨면 `restore.sh --open` |
| `deploy_check` | `systemctl status pob-deploy.timer`와 `logs/deploy.log`. GitHub에 못 닿았거나 타이머가 멈췄다. 앱은 그대로 돈다 |
| `deploy_status` | `/opt/pob/state/public/status.json`이 없거나 깨졌다. `status.sh`가 다시 쓴다 |
| `database` | 디스크 여유를 보고 앱을 다시 켠다(1번의 명령). 그대로면 5번 |
| `residue` | 앱은 그대로 돈다. 앱 로그의 `[db] 지운 글자를 비우지 못함: <종류>`를 본다. `SQLITE_FULL`이면 디스크, `SQLITE_CORRUPT`면 DB가 깨진 것이니 성한 백업으로 복원, 로그가 없으면 DB를 오래 연 다른 프로세스가 있는지. 한 시간마다, 앱을 다시 켤 때도 한 번 더 한다 |
| `plaza_waiting` | 고장이 아니다. `plaza queue`로 보고 처리한다(아래 "운영자 (광장 검수)") |
| `plaza_files` | 앱은 그대로 돌고 그 사진은 열리지 않는다. 앱 로그의 `[plaza] 사진 파일 …개를 못 지움: <종류>`나 `[sweep] …지우지 못함`을 본다. `EACCES`·`EPERM`이면 `/opt/pob/data/plaza-photos-gated`의 주인이 uid 1000인지, `EROFS`·`EIO`면 디스크. 고치면 한 시간 안에 저절로 지워지고, 내린 사진은 `plaza photo-no <사진>`을 다시 하면 바로 지워진다. `plaza queue`에 남은 파일이 없어야 끝난 것이다 |

**5. 데이터가 잘못됐을 때만 복원한다.** 백업 뒤의 기록은 사라지므로 마지막 수단이다. 먼저 정말 깨졌는지 본다. `ok`가 아니면 깨진 것이다.

```bash
HOME=/tmp setpriv --reuid=1000 --regid=1000 --clear-groups sqlite3 -readonly /opt/pob/data/haru-dungeon.sqlite 'PRAGMA integrity_check;'
```

배포 직후부터 잘못됐으면 `backups/pre-deploy/`, 아니면 `backups/daily/`에서 가장 가까운 것을 골라 `restore.sh`(위 "백업과 복원"). 끝나면 `restore.sh --check`로 보고 `restore.sh --open`으로 연다.

**6. 확인한다.** 새 익명 계정으로 기록 하나가 저장되는지 본 뒤 그 계정을 지운다. `<공개 주소>/api/status`는 200이어야 한다. 되돌린 뒤라면 고친 버전이 배포될 때까지 `deploy`가, 배포 타이머를 멈췄다면 `deploy_check`가 남는 것이 맞다. 하루 넘게 기다린 신고나 사진이 있으면 `plaza_waiting`도 남는다.

## 되돌리기

배포가 실패하면 스스로 되돌린다(위 "자동 배포"). 새 버전이 뜨긴 했는데 쓸 수 없을 때는 손으로 한다. 서버에 남은 앞 이미지로 바꾸므로 빌드하지 않는다.

```bash
/opt/pob/bin/rollback.sh            # 직전에 돌던 버전으로
/opt/pob/bin/rollback.sh <커밋>      # 그 커밋으로 (남은 것: docker image ls pob-app)
```

- DB는 건드리지 않는다. 마이그레이션은 칸과 표를 더하기만 해서 앞 버전이 새 DB를 연다(아래 연습). 칸을 지우거나 이름을 바꾸는 마이그레이션을 넣는 배포는 이 길로 못 되돌린다 — 그때는 `backups/pre-deploy/`로 복원까지 한다.
- **사진 확인이 생긴 버전(2026-12-25, 표 `plaza_moderation_log`)보다 앞으로 되돌리면 광장 사진이 모두 닫힌다.** 확인하지 않은 사진과 내린 사진이 열리지 않게 하려는 것이고, 따로 할 일은 없다. 앞 버전은 확인 여부를 몰라서 닿을 수 있는 사진을 누구에게나 준다. 그 코드는 바꿀 수 없으므로 사진에 닿지 못하게 한다(`server/src/plaza/photoGate.ts`).
  - 사진 파일은 앞 버전이 모르는 `data/plaza-photos-gated/`에 있고, 앞 버전이 찾는 `data/plaza-photos`는 아무 데도 가리키지 않는 링크다. **되돌린 동안 이미 확인한 사진까지 깨진 그림으로 보이고, 사진 올리기는 실패한다**("서버에서 문제가 발생했어요"). 글, 신고·연락, 계정 지우기는 그대로 된다. 고친 버전이 켜지면 확인한 사진은 저절로 다시 보인다.
  - 링크는 배포의 마이그레이션 단계가 컨테이너를 바꾸기 전에 만든다. 새 버전이 한 번도 뜨지 못하고 앞 버전으로 저절로 돌아가도, DB까지 배포 전으로 돌아가도 막혀 있다. 그 단계부터 교체까지 잠깐(보통 1분 안) 돌던 앞 버전에서도 사진이 안 보인다.
  - **링크를 지우거나 폴더를 원래 이름으로 돌리지 않는다.** 확인하지 않은 사진이 모두에게 보인다.
  - 앞 버전에서 지운 계정·글의 사진 파일은 고친 버전이 켜지고 한 시간쯤 뒤 치운다. 되돌린 동안 매일 백업은 그대로 사진을 뜬다.
  - DB도 사진을 받지 않는다(트리거 `plaza_photos_review_guard`, `server/src/db/index.ts`). 폴더를 다른 곳에 둔 서버까지 막으려는 것이다.
- DB 파일이 바뀌면(`restore.sh`, 배포가 스스로 하는 DB 되돌리기, 서버 옮기기) 새 버전은 거기 적힌 "확인함"을 믿지 않고 모든 사진을 확인 전으로 돌린다. 앱 로그에 `[plaza] DB가 바뀌어 확인한 사진 …장을 다시 확인 전으로 돌림`. 예외는 `restore.sh`가 지금까지의 상태를 빠짐없이 옮기고 믿는 DB로 적은 때다(위 "백업과 복원").
- 앞 버전이 안 뜨면 원래 버전을 다시 띄우고, 그것도 안 뜨면 바깥 공개를 닫는다. 닫혀 있던 공개는 되돌려도 닫힌 채다. 바꾸기 전에 앱 로그를 `logs/app-<때>.log`로 떠 둔다(최근 10개).
- 직전 버전을 모른다고 하면 함께 나오는 배포 차례에서 커밋을 골라 준다.
- 2026-12-25 이전 버전은 지운 글자를 비우지 않는다(`docs/PRIVACY_AND_SAFETY.md` 6.5). DB는 그대로 열리고, 되돌린 동안 쌓인 것은 고친 버전이 다시 켜질 때 한꺼번에 비운다.
- 되돌린 뒤 자동 배포는 그때의 main을 다시 올리지 않는다. **main이 움직이면 다시 배포하므로**, 다른 일이 머지되기 전에 원인 커밋을 `git revert`해서 main에 넣는다. 그때까지 아예 멈추려면 `systemctl stop pob-deploy.timer && POB_HOME=/opt/pob bash -c '. /opt/pob/bin/lib.sh; drop_old_backups' && echo 치움`, 끝나면 `systemctl start pob-deploy.timer`. 뒤의 것은 다음 04:10 전에 기한이 되는 백업을 치운다. 빼면 백업이 14일을 넘길 수 있다. `치움`이 안 나오면 타이머만 멈춘 것이니 1분 뒤 같은 줄을 다시 한다(백업이 도는 중이면 기다리다 실패한다).
- 고친 커밋을 이미 머지한 뒤에 되돌렸으면 그 커밋도 멈춰 있다. `/opt/pob/bin/deploy.sh --force`로 올린다.
- 고친 버전이 배포되거나 `rollback.sh <main 커밋>`으로 다시 돌아갈 때까지 `/api/status`는 `deploy` 때문에 503이다.

**나이 구간이 들어간 버전(POB-30)보다 앞으로 되돌리면 나이 보호가 풀린다.** 시행일이 지난 뒤라면 되돌리기 전에 읽는다.

- 앞 버전은 나이 구간을 모른다. 만 14세 미만을 고른 사람의 광장 글·연락 방법·사진·공유 카드·댓글과 만 14~18세의 과외 글이 남에게 다시 보이고, 멈췄던 새 기록이 열려 원문이 해외 AI로 나간다. 고른 값은 DB에 남아 있어 다시 올리면 돌아온다.
- 그래서 되도록 앞으로 되돌리지 않고 고친 버전을 올린다. 꼭 되돌려야 하면 먼저 고른 사람이 있는지 본다(숫자만 나온다). 0명이면 되돌려도 풀릴 것이 없다. 있으면 되돌려 두는 시간을 짧게 하고, 얼마 동안 풀려 있었는지 적어 둔다.
  ```bash
  HOME=/tmp setpriv --reuid=1000 --regid=1000 --clear-groups sqlite3 -readonly /opt/pob/data/haru-dungeon.sqlite 'select age_band, count(*) from users group by age_band;'
  ```
- 앱과 `/privacy`·`/terms`의 전문도 앞 버전 것으로 돌아간다. 이미 시행한 뒤라면 사실과 다르다.
- 카카오 웹훅이 콘솔에 등록돼 있으면 `POST /api/auth/kakao/events`가 404가 된다. 카카오가 세 시간쯤 다시 보내다 멈추고 웹훅을 끌 수 있다. 되돌린 동안 끊은 사람의 연결은 남는다. 새 버전을 다시 올린 뒤 아래로 길이 살아났는지 보고(400이면 살아 있음, 404면 아직), 콘솔의 웹훅이 `사용함`인지 확인한다.
  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/secevent+jwt' --data x <공개 주소>/api/auth/kakao/events
  ```

## 연습 (2026-12-25)

운영은 읽기만 하고, 같은 VPS의 임시 폴더와 다른 compose 이름(`deploy.env`의 `COMPOSE_PROJECT`)으로 실제 스크립트를 돌렸다. AI는 끄고(`LLM_PROVIDER=mock`), 끝난 뒤 만든 것만 지웠다.

| 연습 | 결과 |
| --- | --- |
| 복원 (`restore.sh`, 그날 새벽 백업 31KB) | 8.7초. 사용자 6·기록 13·모험 13건이 그대로, 무결성 ok, 외래 키 오류 0. 복원한 뒤 새 계정으로 기록·저장·지우기가 됨 |
| 지금 DB를 일부러 망가뜨린 뒤 복원 | 9.0초. 깨진 파일은 `backups/pre-restore/broken-…`로 옮겨짐 |
| 앞 버전으로 (`rollback.sh`, 4c0681e → 276723f) | 11.9초. DB 개수 그대로, 기록·저장·지우기가 됨 |
| 마이그레이션 앞뒤 (d569ca0 ↔ f3d9f45, 17 → 18번) | 새 DB를 앞 버전이 열고 가입·캐릭터 조회가 됨. 5.9초(상태 확인까지만) |
| 안 뜨는 버전으로 되돌리기 | 실패로 끝나고 원래 버전이 돈다. 데이터 그대로. 상태 확인을 8초만 기다리게 해서 22초였다(운영은 60초까지 기다리므로 1분 남짓) |
| 되돌리는 도중 SSH 끊김 | 끝까지 가고 상태 파일이 도는 버전과 같음 |
| 지운 글자 비우기가 든 첫 배포 (POB-45, 그날 새벽 백업 사본) | 켜지며 13ms에 비움. 어느 줄에도 없는 계정·기록 번호 68개 → 0, 한글 조각 29개 → 0. 사용자 표 27개의 내용이 그대로, 무결성 ok, 외래 키 오류 0. 앞 버전으로 되돌리기 9초·다시 올리기 10초·복원 9초 뒤에도 같음 |
| 사진 확인이 처음 들어가는 배포가 실패할 때 (POB-50, 36486a0 → 68baf1f. 운영 서버가 아니라 맥의 로컬 Docker와 합성 자료, 상태 확인은 20초) | 마이그레이션 SQL에서 멈추면 아무것도 안 바뀜. 새 버전이 안 뜨면 30초 만에 앞 버전으로, 앞 버전도 안 뜨면 50초 만에 배포 전 DB로 저절로 되돌아감. 사진 자리를 막은 뒤로는 앞 버전의 `restore.sh`로 DB와 사진을 복원해도 사진이 한 장도 나가지 않음(답이 온 2,006번이 모두 404). 고친 버전을 올린 뒤 파일은 그대로였고, 확인한 사진만 다시 보임 |
| 광장 사진을 확인·내린 뒤의 되돌리기와 복원 (POB-50, 68baf1f. 위와 같은 로컬 Docker) | 확인한 때의 백업 뒤에 내리기·숨기기·지우기·정지·계정 지우기를 하고, 배포 중 저절로 되돌리기(DB까지)·DB만 복원·사진까지 복원·`rollback.sh`·잘못 고른 백업·앞 버전의 `restore.sh`·깨진 DB를 차례로 돌림. 닫힌 사진은 바꾸는 동안에도 나가지 않음(답이 온 12,632번이 모두 404). 결정은 그대로, 정상 사진은 같은 바이트, 광장이 아닌 표는 백업과 같음. 파일을 못 지우게 막아도 닫힌 채 남고, 고친 뒤 다시 켜면 치워짐. 복원 한 번에 2~3초 |
| 백업 뒤에 지운 것이 있을 때의 복원 (POB-50, 2f6c11a. 위와 같은 로컬 Docker와 합성 자료, 매일 백업은 POB-51의 b817e8d) | 백업 뒤에 계정 지우기, 글에서 사진 빼기, 둘 다를 하고 DB만·사진까지 두 번씩 복원한 뒤 새 백업으로 또 복원. 지운 것은 돌아오지 않고 정상 사진은 같은 바이트이며 그 뒤의 매일 백업이 모두 됨. 사진 폴더가 없음·빔·소유자가 다름, 사진 파일 하나가 어디에도 없음, DB가 깨짐·없음에서는 DB를 바꾸지 않고 멈추고, 위 표대로 이어 하면 됨. 사진이 하나도 없는 DB는 폴더가 없어도 멈추지 않음. 닫힌 사진은 바꾸는 동안에도 나가지 않음(답이 온 149,524번이 모두 404) |
| 새 버전도 앞 버전도 안 뜨는 배포에서 저절로 하는 DB 되돌리기 (위와 같음. 이미지는 새로 만들지 않고 있던 것에 얹음) | 백업과 마이그레이션 사이에 지운 계정과 사진도 지운 채 44초 만에 되돌아감. 사진 파일이 모자라면 되돌리지 않고 `failed-down`으로 끝나고, 파일을 찾아 `restore.sh`를 부르면 앱이 뜸 |
| 복원하는 동안과 그 뒤의 바깥 공개 (POB-50, `scripts/tests/restore-public.sh`. 위와 같은 로컬 Docker와 합성 자료, 터널은 작은 중계기, 타이머는 `deploy.sh`를 바로 부름) | 끝남·멈춤·모자란 채·도중에 죽음·배포가 스스로 하는 되돌리기·그것도 실패한 때에 모두 밖에서 닿지 않음. 앱과 컨테이너를 다시 켜고, 타이머와 `deploy.sh --force`와 매일 백업을 돌려도 같음. 점검에 걸리면 `--open`도 열지 않고, 고친 뒤에만 열림. 입력이 틀렸거나 잠겨 시작하지 않은 때는 공개 그대로. 앞 버전의 스크립트로 같은 시험을 돌리면 일곱 묶음이 모두 실패함 |
| 표식과 닉네임 묶음의 기한 (POB-50. 위와 같은 로컬 Docker, 앱의 시계만 앞으로 옮김) | 마지막으로 지운 때에서 13일 22시간 뒤에는 옛 백업으로 복원됨. 14일 1시간 뒤에는 표식이 치워져 같은 백업에서 멈추고 DB는 그대로. 지운 계정의 닉네임은 백업을 바꿔 가며 네 번 복원하고 배포가 스스로 되돌려도 처음 기한 그대로 묶여 있고, 기한 1분 전까지 쓰지 못하다가 기한이 지나면 풀림. 닉네임이 생기기 전 백업은 묶음을 옮길 표가 없어 멈춤 |
| 새 서버를 처음 켠 뒤 두 번째로 켤 때 (POB-50, 새 DB 60개) | 확인한 사진이 모두 그대로. 그 전에는 36개에서 확인 전으로 돌아갔다 — 방금 만든 DB는 만든 때와 바꾼 때가 같을 수 있어 다른 DB로 잘못 보았다(`photoGate.ts` `markOf`) |
| 앞 배포 스크립트로 시작한 첫 배포가 실패할 때 (POB-50, a1c0a05의 스크립트와 앱 → fa54698. 위와 같은 로컬 Docker와 합성 자료) | 새 버전만 안 뜨면 앞 버전으로 돌아가고 공개는 열린 채. 앞 버전도 안 뜨면 DB까지 되돌아가는데, **공개가 열린 채 그 사이에 지운 계정과 공유 카드가 되살아남.** 배포 전 DB로도 안 뜨면 닫혔다는 표시가 없어, 까닭이 풀리면 점검 없이 공개됨. 스크립트를 놓다 끊기면 반쪽 파일이 남음. 그래서 위 "첫 전환"을 둠 |
| "첫 전환" (POB-50, `scripts/tests/restore-public.sh`의 `first`·`firstfail`·`firstdown`·`firstold`. 이 문서의 명령을 그대로 꺼내 돌림. 터널·타이머는 위 "바깥 공개"와 같고, 서버를 다시 켜는 것은 컨테이너를 다시 켜는 것으로 대신함) | 앞 스크립트로는 `failed`(`migrate`)로 끝나고 DB·사진·공개가 그대로. 닫고 바꾼 뒤에는 마이그레이션 실패, 새 버전만 안 뜸, 앞 버전도 안 뜸(DB까지 되돌림), 배포 전 DB로도 안 뜸, 도중에 죽음, `bin`이 없음 어디서도 밖에서 닿지 않고 다시 켜도 닫힌 채. 점검한 뒤 `--open`으로만 열림. 위 표의 "그만두고 돌아가기"도 되고, 앞 버전을 머지해도 스크립트는 그대로 |
| 백업이 내리 실패한 뒤의 마지막 정상 쌍 (POB-50, 같은 시험의 `backup`·`expired`. 백업의 나이는 이름과 표식의 때를 바꿔서 만듦) | 더 새 배포 전 DB가 있을 때, 전에는 13일 23시간이 지나면 매일 DB만 지워지고 사진과 표식이 남아 복원할 짝이 없었다. 이제 타이머가 돌 때도 멈췄을 때도, 새 백업이 복사하다 실패하거나 죽어도 쌍과 두 표식이 그대로. 그 쌍으로 복원하면 정상 사진은 보이고 지운 계정은 돌아오지 않음. 다음 백업이 되면 표식이 새 쌍으로 가고 옛 쌍은 지워짐 |
| 배포 타이머를 멈춘 동안의 보관 기한 (POB-50, 같은 시험의 `paused`. 시계와 타이머 상태만 흉내 내고 치우기와 백업은 진짜) | 전에는 04:10이 아닌 때에 뜬 백업이 길면 14일 23시간까지 남았다. 이제 04:10마다 제때 치우면 가장 오래 남은 것이 14일에서 2초 모자란다. 04:10의 1초 앞·정각·1초 뒤, 멈춘 바로 뒤, 다시 켠 뒤가 맞고, 하나뿐인 정상 쌍은 사흘 내리 복사에 실패해도 표식까지 그대로 |
| 맞는 쌍이 하나도 없을 때의 치우기 (POB-50, 같은 시험의 `partial`과 `expired`. DB에는 사진이 두 장인데 백업에는 한 장만 남김) | 전에는 `notes`나 더 새 빈 폴더가 있으면 그것을 남기고 유일하게 남은 사진을 지웠다. 이제 남은 사진과 DB가 바이트까지 그대로. 그 사진으로는 복원이 멈추고 `--check`·`--open`도 걸려 닫힌 채. 모자라던 사진을 찾아 백업이 되면 옛 폴더는 다음 치우기에서 지워짐 |
| 공개를 다시 여는 점검에서 백업이 실패할 때 (POB-50, 같은 시험의 `reopen`. 점검한 뒤 사진 두 장을 확인하고 엶) | 전에는 앞 백업과 같은 초이거나 시계가 뒤로 가 있으면 백업이 실패해도 열렸고, 사본에는 그 확인이 없었다. 이제 `--check`도 `--open`도 1로 끝나고 닫힌 채이며 터널을 켜려 하지 않음. 앞 쌍과 두 표식은 그대로. 다시 부르면 두 장의 확인까지 든 새 쌍이 생기고 `--open`으로만 열림 |
| 백업 뒤에 올린 사진의 파일 (POB-50, 같은 시험의 `expired`) | 복원한 DB에는 그 사진의 줄이 없어 밖에서도 안에서도 404. 파일은 앱이 켜지고 한 시간쯤 뒤 치우기 전까지 다음 백업에 함께 담기고, 치운 뒤의 백업에는 줄이 있는 사진만 남음 |
| 고친 커밋이 이미 main에 있을 때 되돌리기 | 되돌아가고, `deploy.sh --force`를 안내. 타이머는 멈춰 있음 |

276723f와 그 앞 버전은 끄라는 신호를 받지 못해, 그 버전에서 다른 버전으로 바꿀 때는 10초쯤 더 걸린다(276723f → 4c0681e 20.5초). 그 뒤 버전은 할 일이 없으면 1초 안에 꺼진다. 채우던 이야기나 받던 요청이 있으면 AI를 5초까지만 기다리고, 안 오면 번역 묶음으로 저장한 뒤 늦어도 9초에 끝난다(`server/src/index.ts`).

동시 접속은 맥에서 가짜 AI로 쟀다(`cd server && npm run load -- --users 200`). 운영 주소에는 부하를 걸지 않는다.

| 60초 동안 | 50명 | 200명 (도는 중에 백업·마이그레이션 세 번씩) |
| --- | --- | --- |
| 처리한 요청 | 초당 31 | 초당 133 |
| 실패(답 없음·5xx·4xx·DB 잠금) | 0 | 0 |
| 화면 읽기 p95 (경로마다) | 15~266ms | 4~9ms |
| 저장 p95 | 60ms | 5ms |
| 능력치·이야기를 기다리는 요청 p95 (가짜 AI 1.5~4초) | 3.7초 | 3.7초 |
| 다른 요청을 막은 가장 긴 시간 (`/health` 최대) | 0.2초 | 0.4초 |
| 서버 CPU(코어 하나 기준)·메모리 최고 | 7%·355MB | 20%·372MB |
| 저장한 기록과 DB | 268 = 268 | 1,145 = 1,145 |

- 50명이 더 느린 것은 그때 맥에서 다른 일이 많이 돌았기 때문으로 본다(부하 평균 79 → 44, 200명 때는 22 → 17). 가짜 AI 없이 문장표만 쓴 200명은 부하 평균 79에서 읽기 p95가 0.2~0.5초, 가장 긴 요청이 2.4초였고 실패는 없었다. VPS는 맥보다 느리므로 시간은 그대로 옮겨 읽지 않는다.
- 찾아 고친 것: 앱이 도는 중에 배포의 마이그레이션이 DB를 쓰면 기록 저장이 바로 `SQLITE_BUSY`로 실패할 수 있었다. 이제 트랜잭션이 처음부터 쓰기 잠금을 잡고 최대 5초 기다린다(`server/src/db/index.ts`, 시험 `dbLock.test.ts`).

## 번역 바꾸기

`/opt/pob/app.env` 아래쪽 "번역·능력치" 블록만 고치고 앱 컨테이너를 다시 만든다.

```bash
docker compose -p pob -f /opt/pob/state/compose.yaml up -d --force-recreate app
```

| 쓰임 | 설정 |
| --- | --- |
| OpenAI 번역 (기록당 약 $0.0095) | `LLM_PROVIDER=openai`, `OPENAI_API_KEY=…` (`STAT_DECIDER` 비우면 OpenAI 능력치) |
| 과금 없음 | `LLM_PROVIDER=library`, `STAT_DECIDER=keyword`, `OPENAI_API_KEY` 줄 지우기 |

능력치·기록 종류는 2026-12-10부터 Jev가 먼저 정한다(오너 결정): `app.env`의 `STAT_DECIDER=jev`, `JEV_PROVIDER=treg`, `TREG_TOKEN=`(pob 전용 Treg 키, 값은 `app.env`에만). Jev가 넘기면 OpenAI 결정기 → 키워드 엔진 순이다. 끄려면 `JEV_PROVIDER=off`(그러면 OpenAI가 먼저), 키를 바꾸려면 `TREG_TOKEN`만 고친 뒤 위 명령으로 다시 만든다. 시작 로그 "능력치 결정:" 줄이 지금 순서를 보여 준다. Treg 잔액은 다른 프로젝트와 같이 쓰고, 충전은 오너가 한다.

OpenAI는 2026-12-14부터 카드 결제이고 월 한도는 OpenAI 대시보드에서 정한다. 잔액이나 월 한도가 다하면(429 `insufficient_quota`) 손대지 않아도 번역 묶음·키워드 엔진으로 넘어간다(`docs/GAME_SYSTEM.md` 13절). 앱 로그에 경고가 한 번 남고 상태의 `ai_openai_story`가 켜진다.

## 보안 점검 (공개 주소, 2026-12-10)

`docs/SELF_HOSTING_MAC_MINI.md` 9절을 운영 서버에 맞춰 확인한 결과. 공개 주소로 직접 찔러 봤다.

| 항목 | 결과 |
| --- | --- |
| `JWT_SECRET` | 서버에서 새로 뽑았다(`openssl rand -hex 32`). 값은 `app.env`(600)에만 있고 설치·배포 로그에 찍히지 않는다 |
| `CORS_ORIGIN` | 공개 주소 하나. 다른 출처의 미리 묻기에는 허용 머리글이 없다. 웹은 같은 주소라 CORS가 필요 없다 |
| `.env` 커밋·이미지 | 저장소에 없다. `.dockerignore`가 빼서 이미지 안에도 없다 |
| 운영자 API | `ADMIN_TOKEN` 무작위. `/api/admin/*`은 터널을 거친 요청이면 404(토큰·`X-Forwarded-For`를 붙여도). 운영자 명령은 컨테이너 안에서 |
| LLM 키 | `app.env`에만. 웹 빌드·로그·상태 파일에서 실제 키·`JWT_SECRET` 값을 찾아봤고 없다 |
| 노출 경로 | Cloudflare 이름 붙은 터널 하나. 컨테이너는 포트를 열지 않는다(앱 8080은 compose 망 안에서만) |
| 레이트 리밋·본문 상한 | 켜져 있다. 100KB 본문은 413, 토큰 없는 기록 만들기는 401 |
| `TRUST_PROXY` | `true` — 앱에 닿는 길이 터널뿐이라 Cloudflare가 붙인 `cf-connecting-ip`를 믿는다 |
| 보안 머리글 | HSTS, `nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`, COOP·CORP |
| 백업 | 매일 04:10 KST, 14일 안. VPS 안에만 둔다 (오너 결정, 위 "바깥 보관") |
| 광장 사진 | 장당 3MB, 사람당 10분 20장, 저장 전에 EXIF·GPS를 지운다. 사람당 하루 30MB(아래 "비용 상한")이고, 글에 붙지 않은 것은 하루 뒤 치운다(아래 "사진·그림 청소") |

## 바뀐 약관 시행일

약관과 처리방침은 `packages/shared/src/newTerms.ts`의 날(한국 시각 0시)에 바뀐다. 지금 값은 시작 로그 "바뀐 약관:" 줄과 `<공개 주소>/api/features`의 `newTerms`에서 본다.

미루려면 `/opt/pob/app.env`에 `NEW_TERMS_POSTPONED_TO=YYYY-MM-DD`를 적고 앱 컨테이너를 다시 만든다(위 "번역 바꾸기"의 명령). 앱의 안내와 `/privacy`, `/terms`의 날짜가 그날로 바뀌고, 안내를 닫은 사람에게도 한 번 더 뜬다. 코드의 날보다 이르면 무시한다. 꼴이 틀리면 서버가 뜨지 않는다.

그날 0시에 저절로 바뀌는 것(배포도 재시작도 필요 없다):

- 새 사용자는 "만 14세 이상" 확인 대신 나이 구간을 고르고, 전부터 쓰던 사람에게는 한 번 묻는다. 고르기 전에는 공유·광장 글·연락·댓글·초대가 막힌다.
- 로그인을 확인한 때를 적고, 카카오의 연결 끊기 알림을 받는다.
- 첫 요청이 모든 계정에 닉네임을 만든다(아래 "닉네임 옮기기와 되돌리기"). 앱 로그에 `[db] 닉네임 채움` 한 줄.
- 앱의 처리방침·약관과 `/privacy`·`/terms`가 바뀐 전문이 되고, `/privacy/next`·`/terms/next`는 그리로 보낸다.

0시가 지나면 `<공개 주소>/api/features`의 `newTerms.inForce`가 `true`인지, `/privacy`에 "시행"과 그날이 적혔는지, 새 익명 계정의 `GET /api/me`에 `ageBand` 칸이 있는지 본다.

- 시행일에 맞춰 움직일 코드(나이 구간, 카카오 연결 해제, 닉네임)가 전날까지 운영에 없으면 미룬다. 안내와 실제가 어긋나지 않게.
- 이미 시행된 뒤에는 되도록 미루지 않는다. 새 약관으로 받은 정보가 있는데 지금 전문이 다시 유효하다고 나온다. 그래도 미루면 이미 구간을 고른 사람은 고른 대로 지키고, 고르지 않은 사람과 새 사용자는 시행 전처럼 쓴다. 닉네임은 다시 시행될 때까지 없는 것처럼 움직이고, 고른 닉네임은 그대로 보인다.

## 비용 상한

OpenAI 하루 상한(2026-12-10 오너 결정, `server/src/llm/budget.ts`). 하루는 한국 시간 자정에 새로 시작한다.

| 상한 | 기본 | `app.env` | 넘으면 |
| --- | --- | --- | --- |
| 사람당 하루 OpenAI 기록 | 30건 | `OPENAI_DAILY_RECORDS_PER_USER` | 그 사람의 31건째부터 그날 끝까지 번역 묶음·키워드 엔진 |
| 서비스 전체 하루 OpenAI 비용 | $5 | `OPENAI_DAILY_BUDGET_USD` | 닿은 뒤 그날 끝까지 모든 사람이 번역 묶음·키워드 엔진 |
| 광장 사진 사람당 하루 올리기 | 30MB | `PLAZA_PHOTO_DAILY_MB` | 그날은 429 `photo_daily_limit` |
| 셀카 캐릭터 하루 비용 (위 $5 안의 몫) | $2 | `AVATAR_DAILY_BUDGET_USD` | 그날은 셀카가 닫히고 앱은 색 고르기로 |

- 비용은 OpenAI 응답마다 토큰 수 × 모델 단가(`server/src/llm/openai/pricing.ts`)로 더한다. 가격표에 없는 모델은 표에서 가장 비싼 값, 시간 초과는 요청 크기로 넘치게 센다. 상한에 닿는 순간 이미 나가 있던 몇 건(한 건 약 $0.01)만큼 넘을 수 있다. 실제 청구는 OpenAI 대시보드가 기준이다.
- 건수·돈은 DB 표 `daily_usage`에 있어 다시 켜도 그날 값이 이어진다. 30일 지난 줄은 지운다.
- 상한에 걸려도 화면은 평소 모양이다(금액·"상한" 같은 말은 보이지 않는다). 서비스 전체 상한에 닿으면 앱 로그에 `[budget]` 한 줄이 하루 한 번 남는다. 걸린 기록의 능력치 결정 기록에는 `fallbackReason: "budget"`.
- 바꾸려면 `/opt/pob/app.env`에 위 줄을 적고(비우면 기본값) 앱 컨테이너를 다시 만든다(`번역 바꾸기`의 명령). 오늘 쓴 돈 보기:

```bash
docker compose -p pob -f /opt/pob/state/compose.yaml exec app node -e "const D=require('better-sqlite3');const d=new D(process.env.DATABASE_URL.replace(/^file:/,''),{readonly:true});console.log(d.prepare(\"select day, amount/1e6 as usd from daily_usage where subject='*' and kind='openai_micro_usd' order by day desc limit 7\").all())"
```

그 밖의 상한: 기록 만들기 사람당 1분 8번(`server/src/app.ts` `DEFAULT_RATE_LIMITS.generate`), 익명 계정 만들기 IP당 5분 10번, 광장 글 하루 3~10개, 사진 10분 20장.

## 셀카 캐릭터 (2026-12-11)

`GAME_SYSTEM.md` 25절. `OPENAI_API_KEY`가 있으면 켜진다(`AVATAR_SELFIE=off`로 끈다). 한 사람 한 번 $0.064·약 30초(`gpt-image-2` medium), 사람당 셀카로 세 번까지. 셀카 캐릭터마다 첫 레벨업 코트를 입은 모습을 한 번 더 그린다($0.067·약 27초) — 새 사람 한 명에 약 $0.13, 셀카 몫 $2로 하루 15명쯤. 비용은 위 하루 상한에 더하고 그 안에서 셀카 몫 $2(코트도 같은 몫).

| `app.env` | 기본 | 뜻 |
| --- | --- | --- |
| `AVATAR_SELFIE` | 키가 있으면 `openai` | `off`면 셀카 닫힘(색 고르기만) |
| `OPENAI_IMAGE_MODEL` / `OPENAI_IMAGE_QUALITY` | `gpt-image-2` / `medium` | 바꾸면 그림 품질을 다시 볼 것(low는 테두리가 물러 쓰지 않았다) |
| `AVATAR_DAILY_BUDGET_USD` | 2 | 셀카 하루 몫 |
| `AVATAR_DIR` | 컨테이너 `/data/avatars` | 그린 그림(사람마다 열두 장, 코트 차림까지 스물네 장 — 약 1MB) |

- **잔액·월 한도**: 다하면 429 `insufficient_quota`가 와서 10분씩 쉬며 셀카가 닫힌다 — 앱은 색 고르기로 간다(돈이 들지 않는다). 대시보드에서 풀리면 저절로 다시 열린다.
- **백업하지 않는다**: 그림은 다시 그리거나 색을 다시 고르면 되는 것이라 `backup.sh`에 넣지 않았다. 그림이 사라지면 앱은 받지 못한 그림 대신 윤슬을 그린다.
- 셀카 사진은 어디에도 쓰지 않는다(메모리에서만). 앱 로그에는 실패할 때 `[avatar] 셀카 캐릭터 실패: <종류>` 한 줄만. 코트 차림은 `[avatar] 코트 차림 완성 (…초, $…)`·`[avatar] 코트 차림 실패: <종류>` — 안 되면 그 사람은 그날 코트 없이 지금 모습이다.

## 로그인 (Apple·Google·카카오, 2026-12-11)

익명 계정에 로그인을 잇고(첫 레벨업 버프권), 다른 기기에서 그 로그인으로 불러온다 (`docs/API_SPEC.md` "계정 지키기"). 웹 로그인은 제공자 화면에 다녀와 `<공개 주소>/auth/callback`으로 돌아온다.

운영: Google(2026-12-11)·카카오(2026-12-14) 켜짐. Apple은 Apple Developer Program 가입(연회비) 전이라 미룸 — 키가 없어 단추가 나오지 않는다.

| `app.env` | 값 | 콘솔 |
| --- | --- | --- |
| `GOOGLE_CLIENT_IDS` | 웹 클라이언트 id (맨 앞) | Google Cloud 프로젝트 `harudungeon`(nobaprotocol.com 조직) → Google 인증 플랫폼. 외부·프로덕션, 범위 없음(openid만). 웹 클라이언트 "하루던전 웹": 승인된 출처 공개 주소·`http://localhost:8081`, 리디렉션 `…/auth/callback` |
| `KAKAO_CLIENT_IDS` | REST API 키 (맨 앞) | Kakao Developers 앱 "하루던전"(회사명 노바프로토콜, 분류 Lifestyle, 대표 도메인 공개 주소) → 카카오 로그인 > 일반: 카카오 로그인·OpenID Connect 켜기. 동의 항목은 모두 요청 안 함(범위 openid라 회원번호만 받는다, 닉네임·이메일·전화 없음). 앱 > 플랫폼 키 > REST API 키: 카카오 로그인 리다이렉트 URI `…/auth/callback`·`http://localhost:8081/auth/callback`. JavaScript 키: SDK 도메인 공개 주소·`http://localhost:8081` |
| `KAKAO_CLIENT_SECRET` | 켜져 있음 (비밀값) | REST API 키 화면의 Client Secret > 카카오 로그인 코드. 새 키는 기본으로 켜진다 — 다시 발급하면 `app.env`도 바꾼다 |
| `APPLE_CLIENT_IDS` | Services ID (맨 앞) | 아직 없음. Apple Developer → App ID에 Sign in with Apple, 웹용 Services ID(도메인·리턴 URL `…/auth/callback`) |

- 클라이언트 id는 비밀값이 아니다(id_token의 aud를 맞춰 볼 뿐, 웹 로그인이 `GET /api/auth/providers`로 받아 간다). client secret만 비밀값이다 — `app.env`(600)에만 두고 출력하지 않는다.
- 바꾼 뒤 앱 컨테이너를 다시 만든다: `docker compose -p pob -f /opt/pob/state/compose.yaml up -d --force-recreate app`. 켜졌는지는 `curl -s <공개 주소>/api/auth/providers`.
- 키가 없는 제공자는 단추가 나오지 않는다. 네이티브 앱(iOS·Android)의 Google·카카오 로그인은 시스템 브라우저로 웹 로그인을 거치므로 새 키나 새 리다이렉트 주소가 없다. 대신 `app.env`에 `PUBLIC_WEB_URL=<공개 주소>`와 `AUTH_NATIVE_LOGIN=true`가 둘 다 있어야 켜진다. **지금은 `AUTH_NATIVE_LOGIN`을 넣지 않는다** — 다른 앱이 시작한 로그인으로 남의 계정에 들어가는 길이 있어, 돌아오는 주소를 https 앱 링크로 바꾼 뒤(POB-47)에 켠다(`docs/API_SPEC.md` "남는 위험"). `PUBLIC_WEB_URL`은 친구 초대 링크에도 쓰고, 그것만으로는 로그인이 켜지지 않는다. 꺼져 있는지는 `/api/auth/providers`의 `native`가 `[]`인지로 본다. iOS 앱을 심사에 내기 전에 Apple 로그인도 켠다 — App Store 심사 지침 4.8은 Google 같은 제3자 로그인을 쓰는 앱에 조건을 갖춘 다른 로그인을 함께 요구한다.
- 카카오 연결 끊기 알림: 서버는 받을 준비가 됐고(`POST /api/auth/kakao/events`, `docs/API_SPEC.md`) **콘솔 등록이 남았다**. 새 비밀값은 없다. Kakao Developers 앱 "하루던전" → 앱 > 웹훅 > **계정 상태 변경 웹훅** > 웹훅 등록:
  - 상태: 사용함
  - 웹훅 URL: `<공개 주소>/api/auth/kakao/events`
  - 변경 이벤트: 카테고리 `OAUTH`에서 `User Unlinked` 하나만. `연결 해제 웹훅`(어드민 키 방식)은 비워 둔다.
  - 이 코드가 배포되고 **바뀐 약관이 시행된 뒤에** 등록한다. 그 전에는 알림이 404다. 세 시간 넘게 답을 못 받으면 카카오가 웹훅을 끈다. 그러면 같은 화면에서 다시 `사용함`으로 바꾼다.
  - 확인: 도구 > 웹훅 테스트. 고른 계정의 카카오 상태는 바뀌지 않지만 **우리 서버는 진짜 알림으로 받아 그 계정의 연결을 지운다**(기록은 남고, 앱에서 다시 이으면 된다). 답이 202인지와 앱 로그 `[kakao] 연결 해제: removed`(이은 적 없는 계정이면 `unknown`)를 본다. 앱 로그에 아무것도 없이 403(1010)이면 Cloudflare 보안 검사가 막은 것이다 — `/api/auth/kakao/events`만 건너뛰게 한다.
  - 콘솔에서 대표 키를 바꾸기 **전에** 새 REST API 키를 `KAKAO_CLIENT_IDS` **뒤에** 더한다. 아니면 알림이 `invalid_audience`로 거절된다. 로그인도 새 키로 옮기려면 새 키에 리다이렉트 URI를 등록한 뒤 맨 앞으로 옮기고, `KAKAO_CLIENT_SECRET`도 새 키 것으로 함께 바꾼다(맨 앞 키가 로그인에 쓰인다).
- 운영 확인은 새 익명 계정으로 첫 하루 → 버프권 "카카오로 로그인"(또는 Google) → 버프권 받기, 저장소를 비우고 "다른 기기 기록 불러오기". 끝나면 `DELETE /api/me`로 지운다(연결 줄도 함께 지워진다).

## 닉네임 옮기기와 되돌리기 (2026-12-25)

옮기기는 두 번으로 나뉜다. 손으로 할 일은 없다.

1. **배포 때** — 마이그레이션 `0020_nicknames.sql`이 `users`에 빈 칸 다섯(`nickname`·`nickname_key`·`nickname_changed_at`·`nickname_pick`·`nickname_repick`)과 빈 표 `nickname_holds`만 더한다. 이름은 하나도 만들지 않고, 화면과 API는 전과 같다.
2. **바뀐 약관이 시행된 뒤 첫 요청에서** — `ensureNicknames`(`server/src/social/nicknames.ts`)가 닉네임이 없는 계정 모두에게 한 트랜잭션으로 준다. 켜 둔 서버가 0시를 넘겨도, 그 뒤에 다시 켜도 같다. 이미 닉네임이 있는 계정은 건드리지 않아 몇 번 돌아도 같고, 앞 버전으로 되돌리거나 백업을 푼 사이 생긴 계정도 다음 요청에서 받는다.

| 옮기기 전 이름 | 닉네임 | `nickname_pick` |
| --- | --- | --- |
| 규칙에 맞고 혼자 쓴다 (광장 NPC 셋도) | 그대로 | 빈 값 |
| 띄어쓰기를 빼면 규칙에 맞고 혼자 쓴다 | 띄어쓰기를 뺀 이름 | `moved` |
| 다른 계정과 겹친다 (영문 대소문자만 달라도, 앞서 겹쳐서 임시 닉네임을 받고 아직 안 고른 계정의 옛 이름과도) | 겹친 계정 모두 임시 닉네임("모험가" + 숫자 여섯 자리) | `moved` |
| "모험가"이거나 규칙에 안 맞는다 | 임시 닉네임 | `moved` |

**확인**: 시행일 0시가 지나고 첫 요청이 오면 앱 로그에 한 줄 `[db] 닉네임 채움 — 사용자 n (겹친 사람 n, 임시 닉네임 n)`. `[db] 닉네임을 못 채움`이 있으면 10초마다 다시 하고 있는 것이다 — 그동안에도 기록은 되고 이름은 "모험가"로 보이며, 닉네임 정하기·바꾸기는 503 `nickname_not_ready`다. 서버가 여럿이면 실제로 옮긴 쪽만 한 줄을 찍는다(옮긴 사람이 0명이면 찍지 않는다). 이름은 찍지 않는다. DB는 개수만 본다:

```bash
docker compose -p pob -f /opt/pob/state/compose.yaml exec app node -e "const D=require('better-sqlite3');const d=new D(process.env.DATABASE_URL.replace(/^file:/,''),{readonly:true});const q=(s)=>d.prepare(s).all();console.log(q('select count(*) as users, count(*)-count(nickname) as empty from users'), q('select nickname_pick as pick, count(*) as n from users group by nickname_pick'), q('select count(*) as same from (select nickname_key from users where nickname_key is not null group by nickname_key having count(*)>1)'))"
```

시행 전에는 `empty`가 `users`와 같아야 하고, 시행 뒤에는 0이어야 한다. `same`(겹친 `nickname_key`)은 늘 0이다. `pick`은 `null`이 고른 계정, `moved`가 이름이 바뀌고 아직 안 고른 계정, `first`가 아직 안 고른 새 계정이다. `users`에는 광장 NPC 셋이 들어 있다.

**친구 기능(`FEATURE_SOCIAL`)은 닉네임이 운영에 올라간 뒤에 켠다.** 먼저 켜면 시행일까지 서로 "모험가"로만 보인다.

**되돌리기**: 위 "되돌리기"의 `rollback.sh`로 앞 버전 이미지를 띄운다. DB는 그대로 둔다. 커밋을 적지 않으면 직전에 돌던 버전으로 가므로, 닉네임 뒤에 다른 배포가 있었으면 **닉네임 바로 앞 커밋**을 적는다(`logs/deploy.log`의 "배포 시작 … (지금 …)" 줄).

```bash
/opt/pob/bin/rollback.sh <닉네임 바로 앞 커밋>
```

- 그 이미지가 남아 있지 않을 때만 `systemctl stop pob-deploy.timer && /opt/pob/bin/deploy.sh --ref <닉네임 바로 앞 커밋>`으로 다시 빌드한다. 그 뒤에 `rollback.sh`를 커밋 없이 부르지 않는다 — 직전 버전인 닉네임 버전으로 돌아간다.
- 새 칸은 모두 비어도 되는 칸이라 앞 버전이 모른 채로 돈다. 시행 전에 되돌리면 달라지는 것이 없다.
- 시행 뒤에 되돌리면 이름은 `display_name`으로 보인다. 옮기기는 그 칸을 고치지 않아 고르지 않은 사람은 원래 이름, 고른 사람은 고른 닉네임이다. 새 버전에서 생기고 아직 고르지 않은 계정은 "모험가"다. 공유 카드도 고르거나 바꾼 사람은 그 닉네임이고, 나머지는 올린 때 이름이다.
- 다시 올리면 그사이 생긴 계정이 다음 요청에서 닉네임을 받는다. 앞 버전에서 바꾼 이름은 닉네임에 옮겨지지 않는다. 앞 버전으로 도는 동안 지운 계정의 닉네임은 묶이지 않는다.
- 시행 뒤라면 나이 보호도 함께 풀리는 커밋인지 먼저 본다(위 "되돌리기").

DB까지 되돌리는 것은 DB가 잘못됐을 때만이다. 먼저 `rollback.sh`로 앞 버전을 띄우고 `backups/pre-deploy/`에서 닉네임을 넣은 커밋의 백업으로 복원한다(위 "백업과 복원"). 새 버전인 채로 복원하면 앱이 켜지면서 칸을 다시 만들고, 시행 뒤면 첫 요청이 다시 옮긴다.

지운 계정의 닉네임은 `JWT_SECRET`으로 만든 비교값으로 30일 묶는다. `JWT_SECRET`을 바꾸면 그 묶음이 일찍 풀린다(`docs/PRIVACY_AND_SAFETY.md` 10절).

## 사진·그림 청소

서버가 켜질 때 한 번, 그 뒤 **한 시간마다** `server/src/plaza/sweep.ts`가 돈다: 글에 붙지 않고 **하루(24시간)** 지난 사진(글을 쓰다 그만둔 것)의 줄과 파일, 한 시간 넘은 줄 없는 사진 파일, 내렸는데 남은 사진 파일, 30일 지난 하루 사용량 줄, 기한이 지난 닉네임 묶음 줄(`nickname_holds`)을 지운다. 글을 내리거나 사람을 정지한 것만으로는 사진을 지우지 않는다. 사진 하나를 못 지워도 나머지는 한다. 같은 때 `server/src/db/ownerless.ts`가 없는 사람의 사용량 줄을 지우고, 줄 없는 캐릭터 그림 폴더(한 시간 넘은 것)를 `<열쇠>.gone`으로 옮겼다가 하루 뒤 지운다(위 "백업과 복원"). 지운 것이 있으면 앱 로그에 `[sweep]` 한 줄.

## 운영자 (광장 검수)

운영자 API(`/api/admin/*`)는 터널을 거친 요청이면 없는 것처럼 404다(`server/src/web.ts`). 서버 안에서만 부른다.

서버에 들어가 이 함수를 한 번 붙여 넣으면 아래 명령을 `plaza queue`처럼 쓴다.

```bash
plaza() { docker compose -p pob exec -T app sh -c 'PLAZA_API_URL=http://127.0.0.1:$PORT/api exec node dist/plaza-admin.js "$@"' plaza "$@"; }
```

사진은 운영자 토큰이 있어야 열리므로 주소로 열지 않는다. **내 맥**에서 이 함수를 붙여 넣고 `plaza_photo <사진>`으로 본다. 창을 닫으면 받은 사진도 지워진다.

```bash
plaza_photo() (
  dir=$(mktemp -d) && trap 'rm -r "$dir"' EXIT
  ssh root@<VPS> "docker compose -p pob exec -T app sh -c 'PLAZA_API_URL=http://127.0.0.1:\$PORT/api exec node dist/plaza-admin.js photo $1'" > "$dir/photo.jpg" &&
    qlmanage -p "$dir/photo.jpg" > /dev/null 2>&1
)
```

**하루에 한 번 `plaza queue`를 본다.** 신고와 새 사진은 따로 알림이 오지 않는다. 하루 넘게 기다린 것이 있으면 상태 점검에 `plaza_waiting`이 켜진다(위 "상태 점검").

1. `plaza queue` — 신고가 한 건이라도 들어온 글·사람·광고, 신고가 쌓여 숨은 글, 확인 전 사진이 오래 기다린 것부터 나온다. 신고한 사람이 누구인지는 나오지 않는다. 지우지 못한 사진 파일이 있으면 맨 위에 나온다.
2. 사진은 같이 나온 사진 번호로 내 맥에서 `plaza_photo <사진>`을 해서 본다. 남에게 보내거나 따로 저장하지 않는다.
3. 아래에서 하나를 골라 처리한다. 처리한 것은 목록에서 빠진다.
4. `plaza log` — 무엇을 언제 했는지 최근 것부터 나온다.

| 대상 | 명령 | 하는 일 |
| --- | --- | --- |
| 글 | `hide <글>` | 내림. 남에게 안 보이고 쓴 사람에게는 "내린 글". 사진은 쓴 사람에게도 닫히고 파일은 남는다 |
| | `restore <글>` | 되돌림. 숨었거나 내린 글을 다시 보이게 |
| | `clear <글>` | 문제없음. 보이는 글은 그대로 두고 신고만 닫는다 |
| | `delete <글>` | 지움. 사진 파일까지 지우고 되돌릴 수 없다 |
| | `show <글>` | 글 전체와 지난 신고 |
| 사진 | `photo-ok <사진> [사진…]` | 남에게 보이게 |
| | `photo-no <사진> [사진…]` | 그 사진만 내림. 곧바로 아무에게도 안 열리고 파일을 지운다. 되돌릴 수 없다. 글은 그대로. "파일은 아직 못 지웠어요"가 나오면 다시 한다(파일만 다시 지운다) |
| | `photo <사진>` | 사진 보기. 사진이 그대로 나오므로 위의 `plaza_photo`로 부른다 |
| 사람 | `suspend <사용자> [일수] [까닭]` | 정지(기본 7일). 글을 못 쓰고, 올린 글이 남에게 안 보인다 |
| | `unsuspend <사용자>` | 정지 풀기 |
| | `person-clear <사용자>` | 문제없음. 신고만 닫는다 |
| | `person <사용자>` | 받은 신고와 정지 |
| 광고 | `ad-hide <광고>` / `ad-restore <광고>` | 내림(끄기) / 되돌림(켜기) |
| | `ad-clear <광고>` | 문제없음. 신고한 사람에게는 그대로 안 보인다 |

- **글과 사람은 따로 처리한다.** 글을 내려도 그 사람을 향한 신고는 목록에 남는다. 사람을 정지해도 글 신고는 남는다.
- "신고한 뒤에 고친 글"이 붙어 있으면 지금 내용이 신고한 내용이 아닐 수 있다.
- **사진에서 볼 것**: 성적인 것, 잔인한 것, 다른 사람 얼굴이나 신분증·전화번호·주소, 사고팔 수 없는 물건, 미성년자가 위험해 보이는 것. 하나라도 있으면 `photo-no`.
- **아동·청소년 성착취물이나 불법 촬영물로 보이면** `photo-no`와 `delete`를 쓰지 않는다(파일이 지워진다). `hide <글>`로 내리고(쓴 사람에게도 사진이 닫힌다. 파일은 그대로 남고 청소도 지우지 않는다) `suspend`로 막은 뒤, 사진을 다시 열거나 내려받거나 옮기거나 보내지 않는다. 어디에 신고하고 얼마나 보존할지는 법무 확인을 먼저 받는다(아직 정하지 않았다).
- 사람 신고의 "신고 4건 (1명)"은 한 사람이 글 넷에서 신고했다는 뜻이다. 건수만 보고 정지하지 않는다.
- 광고는 DB 표 `plaza_ads`에 넣는다. `url`에 `https://…` 주소가 없으면 나오지 않는다. 그만 내보낼 때는 줄을 지우지 말고 `ad-hide`로 끈다.
- 사진 확인이 생기기 전(2026-12-25 전)에 올라온 사진도 모두 확인 전으로 바뀐다. 이 버전을 배포한 날 `plaza queue`로 한 번 확인한다. 그 전까지 `/api/status`는 `plaza_waiting` 때문에 503일 수 있다.

## 웹 앱 (PWA)

- `public/manifest.webmanifest`(이름 하루던전, `display: standalone`, 노말 낮 바탕 색), 아이콘 `public/icons/`(윤슬, `scripts/pwa/make_icons.py`로 다시 만든다), `src/app/+html.tsx`의 iOS 머리글(홈 화면 이름, 상태 막대, apple-touch-icon).
- 상태 막대·브라우저 테두리 색(`theme-color`)은 앱 바탕을 따른다 — 처음은 첫 칠 스크립트(`src/theme/firstPaint.ts`), 뒤로는 `src/theme/surface.tsx`.
- 새 버전: 화면 HTML은 `no-cache`라 새로 열면 새 버전이다. 홈 화면 앱을 닫지 않고 두었다가 10분 넘게 지나 다시 보면 `/version.json`을 확인해 새 버전이면 새로 연다(`src/utils/webUpdate.ts`). 서비스 워커는 쓰지 않는다(오래된 버전이 남는 일이 없게).

아이폰에서 홈 화면에 추가: Safari로 공개 주소 열기 → 아래 가운데 공유 단추 → "홈 화면에 추가".

## 시험 배포

머지 전 커밋은 운영 서버의 `repo/`에 그 브랜치를 받아 두고 `deploy.sh --ref <ref>`로 시험한다. 깨진 빌드는 공개 저장소에 올리지 않고 `git push root@<VPS>:/opt/pob/repo HEAD:refs/heads/<시험 브랜치>`로 서버 저장소에만 넣어 시험한다.
