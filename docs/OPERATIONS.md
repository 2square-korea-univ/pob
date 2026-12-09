# 운영 (OPERATIONS)

지인에게 여는 운영 서버를 이 맥에서 늘 돌리는 방법이다. 개발 서버(`npm run dev`, 워커 워크트리)와 폴더·포트·DB·launchd 라벨이 모두 다르다. 셀프호스팅 일반 내용(환경변수 표, 시크릿 교체)은 `docs/SELF_HOSTING_MAC_MINI.md`에 있다.

## 한눈에

```
휴대폰 브라우저 ─https─▶ Cloudflare ─터널─▶ 127.0.0.1:<PORT> ─▶ 운영 서버 (current/server, launchd)
                                                                ├─ /        웹 정적 빌드 (current/dist)
                                                                └─ /api/*   API (앞의 /api를 떼고 넘김)
                                                                      └─ shared/data/ (SQLite, 광장 사진)
```

- 웹과 API가 한 주소다(`server/src/web.ts`). 웹 빌드는 `EXPO_PUBLIC_API_BASE_URL=/api`로 만들어 주소가 바뀌어도 다시 빌드할 필요가 없고, CORS도 쓰지 않는다.
- 서버는 `HOST=127.0.0.1`로만 듣는다. 밖에서는 터널(또는 `tailscale serve`)로만 닿는다.
- 웹 로그인 토큰은 브라우저의 그 주소(origin)에 묶인다. 주소를 바꾸면 웹 사용자는 새 익명 계정이 되므로 공개 주소는 오래 쓸 것으로 정한다.

## 운영 폴더

기본 `~/services/haru-dungeon` (`HARU_HOME`으로 바꿀 수 있다). 저장소에는 일반 스크립트(`scripts/deploy/`)만 있고, 이 맥에만 맞는 값은 전부 운영 폴더에 있다.

| 자리 | 내용 |
| --- | --- |
| `deploy.env` | 이 맥 설정: node 폴더, 포트(기본 18790), 공개 주소, launchd 라벨(`com.haru-dungeon`), 보관 개수. 비밀값 없음 |
| `shared/server.env` | 운영 서버 `.env` (권한 600). `JWT_SECRET`·`ADMIN_TOKEN`·OpenAI 키. 각 배포의 `server/.env`가 이 파일을 가리킨다 |
| `shared/data/` | 운영 DB `haru-dungeon.sqlite`(+WAL), 광장 사진 `plaza-photos/` |
| `repo.git/` | GitHub에서 받는 bare 저장소 |
| `releases/<때>-<커밋>/` | 배포 하나: 소스 + `node_modules` + `server/dist` + `dist`(웹). 최근 3개를 둔다 |
| `current` | 지금 도는 배포를 가리키는 링크 |
| `backups/` | `daily/`(매일, 14일), `pre-deploy/`(배포 직전, 10개), `pre-restore/`(복원 직전), `photos/<때>/`(사진, 14일) |
| `logs/` | `server.log`, `deploy.log`(한 줄 요약), `deploy/<배포>.log`(단계별 전체), `backup.log`, `tunnel.log` |
| `state/status.json` | 지금 도는 커밋, 마지막 배포 시도(결과·실패 단계·로그), 마지막 백업, 마지막 확인 |
| `tunnel/` | 터널 설정·자격 증명 (커밋 금지) |

## launchd 작업

| 라벨 | 하는 일 |
| --- | --- |
| `com.haru-dungeon.server` | 운영 서버. 죽으면 다시 뜨고, 로그인하면 뜬다 |
| `com.haru-dungeon.deploy` | 3분마다 `deploy.sh` — main에 새 커밋이 있으면 배포 |
| `com.haru-dungeon.backup` | 매일 04:10 `backup.sh` (잠들어 있었으면 깨어날 때) |
| `com.haru-dungeon.awake` | `caffeinate -ims` — 전원에 꽂힌 동안 맥이 잠들지 않게 |
| `com.haru-dungeon.tunnel` | Cloudflare 터널 (`tunnel/config.yml`이 있을 때) |

LaunchAgent라서 **이 맥에 로그인해 있어야 돈다.** 재부팅 뒤 로그인하기 전에는 서버가 멈춰 있다(자동 로그인을 켜거나 LaunchDaemon으로 옮기면 풀린다 — 둘 다 관리자 권한).

## 처음 설치

```bash
# 1) 운영 폴더·설정·비밀값·launchd 작업·첫 배포(지금 main)
HARU_HOME=~/services/haru-dungeon PUBLIC_URL=https://<공개 주소> \
  scripts/deploy/install.sh --translation-from <개발 체크아웃>/server/.env

# 2) 터널 (Cloudflare 계정에 그 도메인 영역이 있어야 한다). 기존 터널 설정은 건드리지 않는다 — 자격 증명은 운영 폴더에
cloudflared tunnel create --credentials-file ~/services/haru-dungeon/tunnel/credentials.json haru-dungeon
cloudflared tunnel route dns haru-dungeon <공개 주소의 호스트 이름>
cat > ~/services/haru-dungeon/tunnel/config.yml <<'EOF'
tunnel: haru-dungeon
credentials-file: <운영 폴더>/tunnel/credentials.json
ingress:
  - hostname: <공개 주소의 호스트 이름>
    service: http://127.0.0.1:18790
  - service: http_status:404
EOF
scripts/deploy/install.sh   # 다시 돌리면 터널 작업도 올린다
```

`install.sh`는 다시 돌려도 된다. `deploy.env`·`server.env`가 있으면 그대로 두고 launchd 작업만 다시 올린다.

## 자동 배포

`deploy.sh`가 3분마다 main을 받아 보고, 새 커밋이면 이 순서로 한다.

1. **DB 백업** — `backups/pre-deploy/`
2. **받기** — `git archive`로 새 `releases/<때>-<커밋>/`
3. **의존성** — 잠금 파일(`package-lock.json`, `server/package-lock.json`)이 지금 배포와 같으면 그 `node_modules`를 APFS 복제(몇 초), 다르면 `npm ci`
4. **빌드** — 서버 `npm run build`, 웹 `npx expo export --platform web` + `version.json`(커밋). Expo 웹 내보내기는 @2x·@3x만 있는 그림(윤슬·장면)을 배율 없는 이름으로 부르므로, 그 이름에 @3x(없으면 @2x)를 복제해 둔다
5. **마이그레이션** — `npm run db:migrate` (운영 DB)
6. **바꾸기·재시작** — `current`를 새 배포로 바꾸고 `launchctl kickstart -k`
7. **상태 확인** — `/api/health`가 답하고 `/version.json`이 새 커밋이어야 통과(40초 안)

실패하면:

- 1~5단계 실패: 새 폴더만 지운다. 도는 서버는 그대로다.
- 7단계 실패: `current`를 직전 배포로 돌리고 재시작한다. 직전 배포도 안 뜨고 이번에 마이그레이션이 돌았으면 1단계 백업으로 DB까지 되돌린다.
- 실패한 커밋은 main이 움직일 때까지 다시 빌드하지 않는다. 고친 커밋을 머지하면 다음 확인에서 배포된다. 같은 커밋을 다시 해 보려면 `deploy.sh --force`.

**실패와 지금 버전을 보는 곳**

```bash
~/services/haru-dungeon/current/scripts/deploy/status.sh   # status.json + launchd + 상태 확인 + 최근 배포 로그
```

- `state/status.json`의 `live.commit`(지금 도는 커밋), `lastAttempt.result`(`succeeded`·`failed`·`rolled-back`·`rolled-back-with-db`·`failed-down`)와 `failedStep`, `log`(그 배포의 전체 로그)
- 공개 주소의 `/version.json` — 지금 서버가 켤 때 읽은 빌드의 커밋
- 실패하면 macOS 알림이 뜬다(`NOTIFY=0`으로 끔)

## 백업과 복원

매일 04:10 `backup.sh`가 운영 DB를 온라인 백업 API로 떠서 무결성 검사 후 gzip으로 두고, 광장 사진은 바뀌지 않은 파일을 전날 것과 하드링크로 묶어 날짜 폴더로 둔다. 14일보다 오래된 것은 지운다. 지운 기록·사진도 백업에서 14일 뒤에 사라진다(개인정보 처리방침의 보관 기간과 같게 둔다).

복원:

```bash
cd ~/services/haru-dungeon
current/scripts/deploy/restore.sh backups/daily/haru-<때>.sqlite.gz [backups/photos/<같은 날 때>]
```

서버를 멈추고, 지금 DB를 `backups/pre-restore/`로 한 번 더 떠 두고, 바꾸고, 다시 켜서 상태 확인까지 한다. 백업 파일이 무결성 검사를 통과하지 못하면 아무것도 바꾸지 않는다.

백업은 이 맥 안에만 있다. 맥 디스크가 망가지면 같이 잃는다 — 오프사이트 복사는 오너가 정한다(백업에 기록 원문이 들어 있어 맡길 곳을 골라야 한다).

## 번역 바꾸기

`shared/server.env` 아래쪽 "번역·능력치" 블록만 고치고 서버를 다시 켠다.

```bash
launchctl kickstart -k gui/$(id -u)/com.haru-dungeon.server
```

| 쓰임 | 설정 |
| --- | --- |
| OpenAI 번역 (기록당 약 $0.0095) | `LLM_PROVIDER=openai`, `OPENAI_API_KEY=…` (`STAT_DECIDER` 비우면 OpenAI 능력치) |
| 과금 없음 | `LLM_PROVIDER=library`, `STAT_DECIDER=keyword`, `OPENAI_API_KEY` 줄 지우기 |

OpenAI 크레딧이 끝나면(429) 따로 손대지 않아도 번역 묶음·키워드 엔진으로 넘어간다(`docs/GAME_SYSTEM.md` 13절). 서버 로그에 경고가 한 번 남는다.

## 비용 상한

지금 있는 것: 기록 만들기 사람당 1분 8번(`server/src/app.ts` `DEFAULT_RATE_LIMITS.generate`), 익명 계정 만들기 IP당 5분 10번, 광장 글 하루 3~10개. **사람당 하루 기록 수 상한은 없다.** 한 사람이 1분 8번을 하루 내내 채우면 OpenAI로 하루 약 $110까지 갈 수 있다(크레딧이 선불이면 남은 크레딧까지만).

## 운영자 (광장 검수)

운영자 API(`/api/admin/*`)는 터널·serve를 거친 요청이면 없는 것처럼 404다(`server/src/web.ts`). 이 맥에서만 부른다.

```bash
cd ~/services/haru-dungeon/current/server
PLAZA_API_URL=http://127.0.0.1:18790/api npm run plaza:admin -- queue
```

## 웹 앱 (PWA)

- `public/manifest.webmanifest`(이름 하루던전, `display: standalone`, 노말 낮 바탕 색), 아이콘 `public/icons/`(윤슬, `scripts/pwa/make_icons.py`로 다시 만든다), `src/app/+html.tsx`의 iOS 머리글(홈 화면 이름, 상태 막대, apple-touch-icon).
- 상태 막대·브라우저 테두리 색(`theme-color`)은 앱 바탕을 따른다 — 처음은 첫 칠 스크립트(`src/theme/firstPaint.ts`), 뒤로는 `src/theme/surface.tsx`.
- 새 버전: 화면 HTML은 `no-cache`라 새로 열면 새 버전이다. 홈 화면 앱을 닫지 않고 두었다가 10분 넘게 지나 다시 보면 `/version.json`을 확인해 새 버전이면 새로 연다(`src/utils/webUpdate.ts`). 서비스 워커는 쓰지 않는다(오래된 버전이 남는 일이 없게).

아이폰에서 홈 화면에 추가: Safari로 공개 주소 열기 → 아래 가운데 공유 단추 → "홈 화면에 추가".

## 시험 배포 (운영을 건드리지 않고)

다른 `HARU_HOME`·`PORT`·`LABEL`로 운영 폴더를 하나 더 만들고, 시험할 커밋을 그 `repo.git`에 밀어 넣고 `deploy.sh --ref <브랜치>`로 돌린다. 깨진 빌드·켜자마자 죽는 서버를 이렇게 시험했다(2026-12-10).
