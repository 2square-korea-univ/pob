# 하루던전 (HaruDungeon)

AI가 사용자의 짧은 일상 기록(한 문장이어도 충분)을 아늑한(cozy) 판타지 모험 일지로 바꿔주는 게이미피케이션 라이프로깅 SNS. 매일이 서사·칭호·스탯 변화·전리품 드랍이 있는 RPG 모험담이 된다.

## 모노레포 구조

```
./                 # 루트 = Expo 모바일 앱 (src/)
packages/shared/   # 서버·모바일 공용 순수 TS 로직 (도메인 타입, 모험 생성 엔진, 프라이버시 감지기)
server/            # Hono API 서버 (Node, 별도 package.json)
```

## 빠른 시작

### 모바일 앱

```bash
cp .env.example .env
npm install
npm start
```

### 서버 (`cd server`)

```bash
cp .env.example .env
npm install
npm run db:migrate && npm run db:seed
npm run dev
```

기본 `LLM_PROVIDER=mock`이라 API 키 없이도 과금 없이 전체 기능을 확인할 수 있다. 실제 Claude 연동은 `docs/SELF_HOSTING_MAC_MINI.md`의 "Claude 실연동 전 체크리스트"를 먼저 확인한다.

## 검증

```bash
npm run typecheck                       # 모바일 앱 타입체크
cd server && npm test && npm run smoke  # 서버 유닛 테스트 + 자체 스모크 테스트 (둘 다 mock, 과금 없음)
```

## 문서

- `docs/PRODUCT_SPEC.md` — 제품 스펙(컨셉, 코어 루프, 정보 구조, 화면별 스펙)
- `docs/DESIGN_SYSTEM.md` — 디자인 토큰, 타이포그래피, 컴포넌트 인벤토리
- `docs/GAME_SYSTEM.md` — 스탯/XP/재화/전리품/칭호/월드 시스템
- `docs/PRIVACY_AND_SAFETY.md` — 프라이버시 경계, sanitize 규칙, 감정 안전 규칙
- `docs/API_SPEC.md` — 서버 API 전체 계약(엔드포인트, 인증, 레이트 리밋)
- `docs/SELF_HOSTING_MAC_MINI.md` — 맥미니 셀프호스팅(설치/배포/백업 복원/롤백/시크릿 로테이션)
- `docs/QA_CHECKLIST.md` — 수동 UX QA 체크리스트
- `docs/IMPLEMENTATION_NOTES.md` — 단계별 구현 기록 및 검증 결과

## 프라이버시 원칙

원본 기록(rawText)은 서버가 소유자 본인에게만 노출하고, 피드에는 항상 sanitize된 판타지 요약만 공유된다.
