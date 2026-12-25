# 기능 스위치

서버 환경변수 `FEATURE_SOCIAL`(친구), `FEATURE_PARTY`(파티), `FEATURE_GUARDIAN`(보호자 동의)는 각각 `on`일 때만 켜진다. 로컬에서는 `cd server && FEATURE_SOCIAL=on LLM_PROVIDER=mock npm start`로 실행한다. 운영에서는 app.env를 바꾸고 다음 배포에서 앱을 다시 만들 때 적용한다. 끄더라도 관계를 지우지 않는다.

- 서버는 `server/src/features.ts`의 `requireFeature(features, 'social')`을 라우트보다 먼저 건다. `app.ts`에서 /invites, /friends, /social은 social, /party와 /parties는 party, /guardian은 guardian으로 묶었다. 그 밖의 경로는 따로 걸어야 한다. 닫힌 요청은 HTTP 404와 `error.code = feature_disabled`를 받는다.
- 앱에서 `import { useFeature } from '@/state/Features'` 후 `const enabled = useFeature('party')`로 진입점과 요청을 함께 가린다. 공개 `GET /features`(운영 /api/features)를 시작, 복귀, 사용 중 1분마다 읽는다. 첫 응답 전과 실패 시 꺼진다. 링크에서 첫 응답을 기다리려면 `useFeaturesReady()`를 쓴다.
- 시험은 `createApp({ ...deps, features: { social: true, party: true } })`처럼 필요한 것만 켠다. 생략한 기능은 꺼진다.
