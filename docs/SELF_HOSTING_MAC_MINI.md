# 맥미니 셀프호스팅 가이드 (SELF_HOSTING_MAC_MINI)

`server/`(Hono + Drizzle + better-sqlite3)를 개인 맥미니에서 상시 구동하기 위한 가이드. 소규모 개인/지인용 서비스를 전제로 한다(단일 서버, 단일 SQLite 파일).

> 지금 지인에게 연 운영 서버는 이 문서가 아니라 **`docs/OPERATIONS.md`**(VPS, Docker compose, Cloudflare 터널, 머지마다 자동 배포, 매일 백업)로 돈다. 이 문서는 환경변수 뜻·시크릿 교체·맥에서 직접 띄우는 법의 참고로 남긴다.

## 요구 사항

- **Node.js >= 20** (`server/package.json`의 `engines.node`). `node -v`로 확인, 없으면 `nvm install 20` 또는 공식 인스톨러.
- macOS(맥미니), 터미널 접근 권한.
- (선택) Homebrew — `cloudflared`, `rclone` 설치에 사용.

## 1. 설치

```bash
cd server
npm install
```

`better-sqlite3`는 네이티브 모듈이라 설치 시 로컬에서 빌드된다. Node 버전이 바뀌면(`nvm use` 등) `npm rebuild better-sqlite3`가 필요할 수 있다.

## 2. 환경변수 설정

```bash
cp .env.example .env
```

`.env` 주요 항목(`server/.env.example` 참고):

| 변수 | 설명 |
| --- | --- |
| `LLM_PROVIDER` | `mock`(기본, 과금 없음), `openai`(OpenAI 판타지 번역, 과금), `claude`(실 API 호출 — 지금은 동의 글과 처리방침에 넣기 전에는 부르지 않는다, `docs/PRIVACY_AND_SAFETY.md` 11.2), `local`(로컬 OpenAI 호환 서버, 과금 없음) |
| `OPENAI_API_KEY` | `LLM_PROVIDER=openai`·`STAT_DECIDER=openai`에 필요. **서버에만** 존재해야 한다. 비우면 아무것도 OpenAI로 가지 않는다 |
| `OPENAI_TRANSLATION_MODEL` / `OPENAI_STAT_MODEL` | 비우면 `gpt-6.2-sol`(번역, 기록당 약 $0.009) / `gpt-6.1-terra`(능력치, 기록당 약 $0.0005). 바꾸면 `scripts/experiments/openai-eval/`로 다시 평가할 것 |
| `STAT_DECIDER` | 능력치 결정 경로 `openai` / `jev` / `keyword`. 비우면 OpenAI 키가 있을 때 `openai`, 없으면 `keyword`. 부팅 로그의 `능력치 결정:` 줄로 상태를 확인한다 |
| `ANTHROPIC_API_KEY` | `LLM_PROVIDER=claude`일 때만 필요. **서버에만** 존재해야 한다 |
| `LOCAL_LLM_BASE_URL` | `LLM_PROVIDER=local`일 때 호출할 OpenAI 호환 서버(mlx-lm/llama.cpp/LM Studio 등). 기본 `http://localhost:8766/v1` |
| `LOCAL_LLM_MODEL` | 비워두면(기본) 로컬 서버 `GET /v1/models`의 첫 모델을 자동 사용 |
| `LOCAL_LLM_TIMEOUT_MS` | 로컬 LLM 호출 타임아웃. 기본 `120000`(2분) — 느린 로컬 모델 고려 |
| `ANTHROPIC_MODEL` | `LLM_PROVIDER=claude`일 때만 사용하는 모델명. 기본값 `claude-opus-4-8`. 값만 바꾸면 재빌드 없이 적용되며 서버 재시작만 필요하다 (`server/src/env.ts`) |
| `JEV_PROVIDER` | Jev 경로. `off`(기본, 2026-12-04부터 꺼 둠), `treg`(`TREG_TOKEN` 필요), `openrouter`(`OPENROUTER_API_KEY` 필요, Treg 수수료 없음). 켜면 `STAT_DECIDER=jev`의 결정기, 또는 OpenAI가 넘길 때의 다음 결정기가 된다 |
| `JEV_MODEL` | 비워두면 `typesafe/jev-1.14`. 바꾸면 `docs/experiments/jev-vs-claude-2026-12-03.md`의 실험을 다시 돌려 문턱을 확인할 것 |
| `TREG_TOKEN` / `OPENROUTER_API_KEY` | Jev 호출 키. 기록당 약 $0.0001. **서버에만** 존재해야 한다 |
| `RUN_LIVE_LLM_TESTS` | 기본 `false`. 라이브 LLM 테스트를 의도적으로 돌릴 때만 `true` (OpenAI·Jev 실제 호출 테스트도 이때만 돈다) |
| `JWT_SECRET` | 프로덕션에서는 반드시 무작위 값으로 교체. **프로덕션(`NODE_ENV=production`)에서 기본값(`dev-secret-change-me`)을 그대로 두면 서버가 기동 즉시 `process.exit(1)`로 종료된다** — 데모용 안전장치가 아니라 하드 실패다 |
| `DATABASE_URL` | 기본 `file:./data/haru-dungeon.sqlite` |
| `PORT` | 기본 `8787` |
| `CORS_ORIGIN` | 개발 중 `*`, 배포 시 실제 클라이언트 오리진으로 제한. **프로덕션에서 `*`로 두면 부팅 로그에 강한 경고가 출력된다**(하드 실패는 아니지만 반드시 제한 권장) |
| `ADMIN_TOKEN` | 광장 운영자 검수 API(`/admin/plaza/*`)와 `npm run plaza:admin`의 토큰(24자 이상, `openssl rand -hex 32`). 비우면 운영자 API가 꺼진다(404). **서버에만** 둔다 |
| `PLAZA_PHOTO_DIR` | 광장 글 사진 폴더. 기본 `./data/plaza-photos`. 서버가 EXIF·GPS를 지운 사진만 여기 저장한다 |

`JWT_SECRET`은 아래 명령으로 생성한 값을 붙여넣는다:

```bash
openssl rand -hex 32
```

## 3. SQLite 위치와 마이그레이션 / 시드 / 백업

- DB 파일: `server/data/haru-dungeon.sqlite` (+ `-shm`, `-wal` — WAL 모드로 동작, `server/src/db/index.ts`에서 `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`(5초), `secure_delete = ON` 설정). `busy_timeout`은 동시 쓰기 시 즉시 `SQLITE_BUSY`로 실패하는 대신 잠시 대기 후 재시도하게 한다. 디렉터리는 자동 생성된다.
- 마이그레이션 SQL: `server/drizzle/0000_high_edwin_jarvis.sql`, `server/drizzle/0001_slim_pride.sql` 두 파일이 순서대로 적용된다. `npm run db:migrate`를 새 환경에서 처음 실행하면 두 파일이 자동으로 순차 적용된다. 스키마를 바꾼 뒤에는 `npm run db:generate`로 새 마이그레이션을 추가 생성한다(drizzle-kit).

```bash
npm run db:migrate   # 마이그레이션 적용 (앱 최초 구동 전 또는 스키마 변경 후)
npm run db:seed      # 카탈로그(전리품/월드) + 데모 NPC 피드(민지/현우/소희) 시드 — 멱등, 여러 번 실행해도 안전
npm run db:backup    # 온라인 백업 → server/data/backups/haru-dungeon-YYYYMMDD-HHmmss.sqlite
npm run skills:backfill  # 숙련도가 생기기 전 기록의 숙련 경험치 채우기 — 멱등, 서버 시작·db:migrate 때도 자동
```

`db:backup`은 better-sqlite3의 온라인 백업 API(`sqlite.backup(dest)`)를 사용해 WAL 중에도 안전하게 스냅샷을 뜨고, 사본에서 지운 글자를 비운다(`server/src/db/backup.ts`). 깨진 DB면 사본을 남기지 않고 실패한다.

실제로는 서버 부팅 시(`src/index.ts`)에도 `runMigrations` + `ensureCatalog` + `seedDemoFeed`가 멱등하게 자동 실행되므로, 로컬 데모 용도로는 `db:migrate`/`db:seed`를 수동으로 안 돌려도 첫 `npm run dev`/`start` 시점에 자동으로 채워진다. 다만 CI나 스크립트에서 명시적으로 검증하고 싶을 때는 위 명령을 직접 사용한다.

## 4. 개발 서버 실행

```bash
npm run dev   # tsx watch — 코드 변경 시 자동 재시작
```

기본적으로 `http://localhost:8787`에서 뜬다. `npm run typecheck`, `npm test`(vitest)도 병행 확인 권장.

## 5. 프로덕션 실행

### 5.1 직접 실행

```bash
npm run build       # tsc --noEmit(타입체크) + esbuild 번들 → dist/index.js
npm run start:prod  # node dist/index.js
```

### 5.2 pm2 (권장 — 재시작/로그 관리)

```bash
npm install -g pm2   # 최초 1회
pm2 start ecosystem.config.cjs
pm2 save
```

`server/ecosystem.config.cjs`는 `npm run start`(tsx로 직접 실행)를 pm2 프로세스로 감싸고, 로그를 `data/logs/api.out.log` / `api.err.log`에 남기며, 크래시 시 최대 10회 자동 재시작한다. 프로세스 이름은 `haru-dungeon-api`(`ecosystem.config.cjs`의 `apps[0].name`)다. 맥미니 재부팅 후 pm2를 자동 시작하려면:

```bash
pm2 startup   # 안내되는 명령을 그대로 실행 (launchd 서비스 등록)
pm2 save      # 현재 프로세스 목록을 부팅 시 복원 대상으로 저장
```

자주 쓰는 pm2 명령(프로세스 이름 `haru-dungeon-api` 기준):

```bash
pm2 status                    # 실행 중인 프로세스 목록/상태 확인
pm2 logs haru-dungeon-api     # 실시간 로그 스트리밍(Ctrl+C로 종료, 로그 자체는 계속 파일에 쌓임)
pm2 restart haru-dungeon-api  # 코드/환경변수 변경 후 재시작
pm2 stop haru-dungeon-api     # 정지 (백업 복원 등 유지보수 시)
```

### 5.3 launchd로 직접 등록 (pm2 없이)

`~/Library/LaunchAgents/com.haru.api.plist` 예시:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.haru.api</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/node</string>
    <string>/Users/YOUR_USER/app/projects/pob/server/dist/index.js</string>
  </array>
  <key>WorkingDirectory</key>
  <string>/Users/YOUR_USER/app/projects/pob/server</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>/Users/YOUR_USER/app/projects/pob/server/data/logs/launchd.out.log</string>
  <key>StandardErrorPath</key>
  <string>/Users/YOUR_USER/app/projects/pob/server/data/logs/launchd.err.log</string>
</dict>
</plist>
```

등록:

```bash
npm run build   # 먼저 dist/index.js 생성
launchctl load ~/Library/LaunchAgents/com.haru.api.plist
```

`node` 경로와 `WORKING_DIRECTORY`의 절대 경로는 실제 환경에 맞춰 바꾼다(`.env`는 `dotenv/config`로 `cwd`의 `.env`를 읽으므로 `WorkingDirectory`가 `server/`를 가리켜야 한다).

## 6. 백업 전략

- 기본: `npm run db:backup`을 정기적으로 실행해 `data/backups/`에 스냅샷을 쌓는다.
- cron 예시(매일 새벽 3시):

```cron
0 3 * * * cd /Users/YOUR_USER/app/projects/pob/server && find data/backups -name 'haru-dungeon-*.sqlite' -mtime +12 -delete; /usr/local/bin/npm run db:backup >> data/logs/backup.log 2>&1
```

- 처리방침이 "지운 정보는 백업에 최대 14일"이라고 약속하므로 위처럼 묵은 스냅샷을 지운다. `db:backup`은 지우지 않는다.

- launchd로 대체하려면 `StartCalendarInterval`을 쓰는 별도 plist(`com.haru.backup.plist`)를 만들어 `db:backup` 스크립트만 주기 실행하게 구성한다.
- 오프사이트 보관: `data/backups/`를 `rclone`(예: `rclone sync data/backups remote:haru-backups`)이나 iCloud Drive 동기화 폴더에 복사해 로컬 디스크 장애에 대비한다. 백업 파일에는 사용자의 원본 기록(rawText)이 포함되므로 오프사이트 저장소도 신뢰할 수 있는 곳으로 제한한다.
- 백업 파일이 실제로 쌓이고 있는지, 용량이 비정상적으로 커지지 않는지 주기적으로 확인한다.
- **광장 사진은 DB 밖에 있다**: `db:backup`은 SQLite만 뜬다. `PLAZA_PHOTO_DIR`(기본 `data/plaza-photos/`)도 같은 주기로 복사한다(예: `rsync -a --delete data/plaza-photos/ data/backups/plaza-photos/` — `--delete`가 없으면 지운 사진이 계속 남는다). 사진 행은 DB에 있으므로, DB만 되돌리고 사진을 안 되돌리면 깨진 사진이, 그 반대면 쓰이지 않는 파일이 남는다.

## 7. Cloudflare Tunnel로 외부 노출 (선택)

로컬 개발(`npm run dev` + 시뮬레이터/에뮬레이터)에는 터널이 필요 없다. 실기기에서 접속하거나 맥미니 밖에서 접근하려는 경우에만 사용한다.

개요:

1. `brew install cloudflared`
2. `cloudflared tunnel login` — Cloudflare 계정 연결
3. `cloudflared tunnel create haru-api` — 터널 생성(자격 증명 파일 생성됨)
4. `~/.cloudflared/config.yml`에 ingress 규칙 작성:

```yaml
tunnel: haru-api
credentials-file: /Users/YOUR_USER/.cloudflared/<tunnel-id>.json
ingress:
  - hostname: haru-api.yourdomain.com
    service: http://localhost:8787
  - service: http_status:404
```

5. DNS 연결: `cloudflared tunnel route dns haru-api haru-api.yourdomain.com`
6. 실행: `cloudflared tunnel run haru-api` (상시 구동하려면 `cloudflared service install`로 launchd 서비스 등록)
7. 터널 뒤에서는 `server/.env`에 `TRUST_PROXY=true`를 설정한다(클라이언트 IP 기반 rate limit이 올바르게 동작하도록). 터널 없이 포트를 직접 노출하는 구성이라면 반드시 `false`로 유지한다(헤더 스푸핑으로 rate limit이 우회될 수 있다).

이 방식은 라우터에서 포트포워딩을 열 필요가 없다는 장점이 있다(맥미니가 아웃바운드로만 Cloudflare에 연결). 외부 노출 시에는 `CORS_ORIGIN`을 터널 도메인으로 제한하고, `JWT_SECRET`을 기본값에서 교체한 상태여야 한다.

## 8. 절전 방지

맥미니가 잠들면 서버도 응답을 멈춘다. 둘 중 하나를 선택:

- **시스템 설정**: 시스템 설정 → 잠금화면(또는 에너지 절약) → "가능하면 자동으로 절전 모드로 전환" 끄기 + 디스플레이 절전과 별개로 컴퓨터가 잠들지 않도록 설정. (헤드리스로 쓸 경우 디스플레이 절전은 켜둬도 무방)
- **caffeinate**: 데몬처럼 상시 실행 시 `caffeinate -dis &`를 서버 시작 스크립트 앞단에 걸어 디스크/화면/시스템 절전을 모두 방지할 수 있다. pm2/launchd로 서버를 관리한다면 시스템 설정 쪽을 우선 권장(별도 프로세스 관리 부담이 없다).

## 9. 보안 체크리스트

- [ ] `.env`의 `JWT_SECRET`을 기본값(`dev-secret-change-me`)에서 `openssl rand -hex 32`로 교체했는가? (프로덕션에서 기본값이면 서버가 부팅 즉시 `process.exit(1)`로 종료된다: `server/src/env.ts`)
- [ ] `CORS_ORIGIN`을 실제 클라이언트 오리진(터널 도메인 등)으로 제한했는가? (`*`는 개발 전용, 프로덕션에서 `*`면 경고 로그 출력)
- [ ] `.env`가 git에 커밋되지 않았는가? (`server/.env.example`만 커밋 대상)
- [ ] 광장 운영자 API를 쓸 거라면 `ADMIN_TOKEN`을 무작위 값으로 넣었는가? 안 쓸 거면 비워 둔다(경로가 꺼진다). 토큰은 터널 도메인으로 보내는 요청에만 쓰고 앱에는 넣지 않는다
- [ ] `ANTHROPIC_API_KEY`·`TREG_TOKEN`·`OPENROUTER_API_KEY`가 서버 `.env`에만 있고, 모바일 앱의 `EXPO_PUBLIC_*` 변수나 클라이언트 번들에는 절대 없는가? (`src/api/client.ts` 주석 참고: "비밀키는 여기에 절대 넣지 않는다")
- [ ] `npm run db:backup`이 주기적으로 실행되고 오프사이트(rclone/iCloud)에도 복사되고 있는가?
- [ ] Cloudflare Tunnel 등 외부 노출 경로를 신뢰할 수 있는 서비스로만 열었는가? (임의 ngrok 공개 링크 등 장기 방치 금지)
- [ ] 레이트 리밋(`server/src/middleware/rateLimit.ts`, 기본 인메모리)과 요청 본문 64KB 상한(`server/src/app.ts`)이 활성화된 채로 배포됐는가? (테스트/스모크 외 프로덕션에서는 절대 끄지 않는다)
- [ ] Cloudflare Tunnel 등 프록시 뒤에서 서비스 중이라면 `TRUST_PROXY=true`가 설정됐는가? 프록시 뒤에서는 이 값이 없으면 모든 요청이 127.0.0.1로 보여 IP 키 레이트 리밋이 사실상 전역 버킷 하나로 붕괴한다(모든 사용자가 하나의 상한을 공유).

## 10. 백업 복원 (Restore)

`npm run db:backup`으로 만든 스냅샷(`data/backups/haru-dungeon-YYYYMMDD-HHmmss.sqlite`)에서 복원하는 절차. 복원은 서버가 완전히 멈춘 상태에서만 안전하다(WAL 파일 정합성 때문).

```bash
cd server

# 1) 서버 정지
pm2 stop haru-dungeon-api

# 2) 복원할 백업 파일 선택 (예시: 가장 최근 파일)
ls -t data/backups/*.sqlite | head -1

# 3) 현재 DB를 백업 파일로 교체
cp data/backups/haru-dungeon-20260705-030000.sqlite data/haru-dungeon.sqlite

# 4) 오래된 WAL/SHM 잔여 파일 제거 (교체한 DB와 상태가 어긋나면 손상 위험)
rm -f data/haru-dungeon.sqlite-wal data/haru-dungeon.sqlite-shm

# 백업 뒤에 거둔 외부 AI 동의가 되살아나지 않게 비운다. 다음에 보내기 전에 다시 묻는다.
# "no such table"이면 동의가 생기기 전 백업이라 비울 것이 없다
sqlite3 data/haru-dungeon.sqlite 'DELETE FROM ai_consents;'

# 5) 재시작
pm2 restart haru-dungeon-api

# 6) 검증
curl -s http://localhost:8787/health
npm run smoke   # mock 프로바이더로 전체 플로우 재확인 (과금 없음, 별도 임시 DB 사용이라 운영 DB에 영향 없음)
```

`npm run smoke`는 자체 임시 sqlite 파일을 사용하므로 방금 복원한 운영 DB를 건드리지 않는다 — 서버가 정상 기동/응답하는지 확인하는 용도다. 실제 복원된 데이터 확인은 `curl /me`, `/adventures`, `/feed` 등을 토큰과 함께 호출해 본다.

## 11. 업데이트 배포 & 롤백

**배포 전 항상 `npm run db:backup`을 먼저 실행한다.** 마이그레이션이 실패하거나 예상과 다른 동작을 하면 이 백업이 유일한 복구 수단이다.

### 배포

```bash
cd server
npm run db:backup      # 배포 전 스냅샷 필수
git pull
npm install             # 의존성 변경 반영
npm run build           # tsc --noEmit + esbuild 번들
npm run db:migrate      # 신규 마이그레이션 적용 (drizzle, 멱등)
pm2 restart haru-dungeon-api
curl -s http://localhost:8787/health   # 배포 후 헬스체크
```

### 롤백

```bash
cd server
pm2 stop haru-dungeon-api

# 이전 태그/커밋으로 되돌리기
git checkout <previous-tag-or-commit>
npm install
npm run build

# server/src/ai/consent.ts가 없는 커밋이면 동의를 묻지 않고 모두의 기록과 셀카를 외부 AI로 보낸다.
# server/.env를 이렇게 바꾸고 띄운다. 동의를 묻는 버전으로 돌아오면 되돌린다
#   LLM_PROVIDER=library
#   STAT_DECIDER=keyword
#   AVATAR_SELFIE=off

# 스키마가 바뀐 마이그레이션이었다면 배포 전 백업으로 DB도 되돌린다
# (마이그레이션이 스키마를 바꾸지 않았다면 이 단계는 생략 가능)
# 되살린 뒤에는 10절처럼 외부 AI 동의도 비운다
cp data/backups/<배포 전 백업 파일>.sqlite data/haru-dungeon.sqlite
rm -f data/haru-dungeon.sqlite-wal data/haru-dungeon.sqlite-shm

pm2 restart haru-dungeon-api
curl -s http://localhost:8787/health
```

## 12. 시크릿 로테이션

### JWT_SECRET 교체

```bash
cd server
openssl rand -hex 32   # 새 값 생성
# server/.env의 JWT_SECRET을 새 값으로 교체
pm2 restart haru-dungeon-api
```

**트레이드오프**: `JWT_SECRET`을 바꾸면 기존에 발급된 모든 토큰이 즉시 무효화된다. 서명 검증이 새 시크릿 기준으로 다시 이루어지기 때문이다. 30일 만료는 갱신(`POST /auth/refresh`)으로 같은 계정을 이어 가지만, 시크릿이 바뀌면 갱신도 서명 검증에서 거절된다. 그래서 사용자는 다음 앱 실행 때 `api.ensureSession()`(`src/api/session.ts`)이 **새 익명 계정**을 발급받는다 — 이전 데이터(모험일지, 인벤토리 등)는 이전 계정에 남아있지만 새 계정에서는 보이지 않는다. 유출 의심 등 불가피한 경우가 아니면 바꾸지 않는다.

### ANTHROPIC_API_KEY 교체

```bash
# 1) Anthropic 콘솔에서 새 API 키 발급
# 2) server/.env의 ANTHROPIC_API_KEY를 새 값으로 교체
cd server
pm2 restart haru-dungeon-api
# 3) 콘솔에서 옛 키를 폐기(revoke)
```

키 교체는 토큰 무효화와 무관하다 — 사용자 세션에는 영향을 주지 않는다.

## 13. 모바일 클라이언트 연결 (기기별 API Base URL)

모바일 앱은 루트 `.env`(`cp .env.example .env`로 생성, `EXPO_PUBLIC_API_BASE_URL`)로 API 서버 주소를 설정한다. 실행 환경별 값:

| 환경 | `EXPO_PUBLIC_API_BASE_URL` | 비고 |
| --- | --- | --- |
| iOS 시뮬레이터 | `http://localhost:8787` | 시뮬레이터는 맥 호스트와 네트워크를 공유 |
| Android 에뮬레이터 | `http://10.0.2.2:8787` | 에뮬레이터 안에서 `localhost`는 에뮬레이터 자기 자신을 가리키므로 반드시 `10.0.2.2` 사용 |
| 실기기 (같은 Wi-Fi) | `http://<맥 LAN IP>:8787` | 맥 LAN IP는 `ipconfig getifaddr en0`로 확인 (예: `http://192.168.0.10:8787`) |
| 외부 접속 (셀프호스팅) | `https://<cloudflare-tunnel-domain>` | Cloudflare Tunnel 설정은 위 "7. Cloudflare Tunnel로 외부 노출" 참고 |

값을 바꾼 뒤에는 Expo dev server를 반드시 재시작해야 반영된다(`EXPO_PUBLIC_*` 변수는 번들 시점에 고정됨). 루트 `.env.example`에도 동일한 안내가 주석으로 포함돼 있다.

## 14. Claude 실연동 전 체크리스트 (pre-flight)

`LLM_PROVIDER=claude`로 전환해 실제 과금이 발생하는 호출을 켜기 전 반드시 확인한다.

- [ ] 처리방침("국외로 보내는 것")과 동의 글(`packages/shared/src/aiConsent.ts`)에 Anthropic을 넣고 판을 올렸는가? `ClaudeAdventureProvider.recipients`도 그 회사로 바꾼다. Claude 요청에는 닉네임과 기분 태그도 실리므로(`adventureGenerationPrompt.ts`) 요청에서 빼거나, "보내는 것"에 함께 적는다. 그 전에는 켜도 한 건도 부르지 않는다(`docs/PRIVACY_AND_SAFETY.md` 11.2)
- [ ] `cd server && npm test` 통과 (mock 프로바이더만 사용, 과금 없음)
- [ ] `npm run smoke` 통과 (21단계 자체 점검, 임시 DB, 과금 없음)
- [ ] `server/.env`에 `LLM_PROVIDER=claude`와 `ANTHROPIC_API_KEY` **둘 다** 설정했는가? (`isClaudeEnabled()`는 두 조건이 모두 참이어야 활성화되며, 하나라도 없으면 자동으로 mock 동작)
- [ ] `ANTHROPIC_MODEL`이 의도한 모델명인지 확인(기본 `claude-opus-4-8`). 변경은 `server/.env` 값만 바꾸고 서버 재시작하면 된다(재빌드 불필요)
- [ ] Anthropic 콘솔에서 지출 한도(spend limit)와 알림(billing alert)을 설정했는가?
- [ ] `RUN_LIVE_LLM_TESTS`는 계속 `false`로 유지했는가? (일반 `npm test`가 과금하지 않도록 보장하는 스위치)
- [ ] `JWT_SECRET`을 프로덕션용 무작위 값으로 교체했는가? (기본값이면 프로덕션에서 부팅 자체가 실패한다)
- [ ] `CORS_ORIGIN`을 실제 클라이언트 오리진으로 제한했는가?
- [ ] 전환 직후 첫 실호출은 앱/curl로 수동 1회 생성해 응답을 직접 확인한다. 실패해도 `FallbackProvider`(`server/src/llm/index.ts`)가 자동으로 mock으로 폴백해 서비스가 죽지 않는다는 점을 인지한다
- [ ] 서버 로그에 `ANTHROPIC_API_KEY`나 사용자 `rawText`가 그대로 찍히지 않는지 확인한다(현재 구현 기준 확인됨 — 에러 메시지만 로깅)
