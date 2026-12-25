# 기능 스위치

덜 끝난 기능을 닫아 두고, 문제가 생긴 기능만 끄는 자리다. 셋뿐이고 서로 상관없다. 운영 기본값은 모두 꺼짐.

| 키 | 환경변수 | 닫는 서버 길 |
| --- | --- | --- |
| `social` (친구) | `FEATURE_SOCIAL` | `/friends/*`, `/invites/*`, `/social/*` |
| `party` (파티) | `FEATURE_PARTY` | `/party/*`, `/parties/*` |
| `guardian` (보호자 동의) | `FEATURE_GUARDIAN` | `/guardian/*` |

`on`일 때만 켜진다. 다른 말(`true`, `1`)이 적혀 있으면 끈 채로 시작 로그에 알린다. 지금 값은 시작 로그 "기능 스위치:" 줄과 `GET /features`(운영 `/api/features`)에서 본다.

`GET /features`에는 스위치가 아닌 `newTerms`(바뀐 약관의 시행일)도 함께 실린다. 앱은 `useNewTerms()`로 읽는다(`docs/PRIVACY_AND_SAFETY.md`). 나이 구간, 닉네임, 카카오 연결 끊기 알림은 기능 스위치가 아니라 이 시행일이 켠다. 앱의 닉네임 화면은 `useNicknameState()`(`src/components/nickname/`)를 보고 그린다.

운영에서 `social`은 닉네임이 올라간 뒤에 켠다 — 먼저 켜면 친구가 서로 "모험가"로만 보인다(`docs/OPERATIONS.md` "닉네임 옮기기와 되돌리기").

## 켜고 끄기

- 로컬: `cd server && FEATURE_SOCIAL=on AUTH_DEV_LOGIN=true LLM_PROVIDER=mock npm run dev`. 친구 초대 단추는 로그인한 계정에만 나와서 개발용 로그인도 켠다.
- 시험: `createApp({ ...deps, features: { social: true } })`. 적지 않은 것은 꺼진다.
- 운영: `/opt/pob/app.env`에서 그 줄을 고치고 앱 컨테이너를 다시 만든다. `app.env`만 고치면 다음 배포까지 아무 일도 없다.

```bash
docker compose -p pob -f /opt/pob/state/compose.yaml up -d --force-recreate app
curl -s <공개 주소>/api/features
```

끄면 그 기능만 멈춘다. 관계와 초대는 지우지 않아서 다시 켜면 그대로다(기한 7일이 지난 초대 코드는 다시 보내야 한다). 켜져 있던 앱은 1~2분 안에 따라온다.

## 서버

- 문은 `server/src/features.ts`의 `requireFeature(features, 'social')`이고 위 길들에는 `app.ts`가 이미 걸었다. 닫힌 요청은 로그인과 상관없이 404 `feature_disabled`다.
- 다른 길에 새 라우트를 내면 직접 건다: `app.use('/me/party/*', requireFeature(features, 'party'))`.
- `/friends`·`/social`·`/party`·`/parties` 아래는 로그인도 `app.ts`가 건다. `/guardian`은 보호자가 로그인 없이 여는 화면이 있으므로 라우트마다 정한다. 레이트 리밋은 각자 건다.
- 초대 표(`invites.kind`)를 파티도 쓰려면 길을 따로 낸다. `/invites/*`와 `/i/<코드>` 화면은 친구 스위치에 묶여 있고, 받을 때 `kind`를 보지 않는다.
- 보호자 스위치를 끄면 `/guardian/*`이 모두 닫힌다. 동의 철회처럼 늘 열려 있어야 하는 것은 이 길 밖에 둔다.

## 앱

- `useFeature('party')`(`@/state/Features`)로 진입점과 요청을 함께 가린다. 시작할 때, 앱으로 돌아올 때, 쓰는 동안 1분마다 서버 값을 받는다.
- 첫 답을 못 받으면 몇 초 더 물어본 뒤 꺼진 것으로 본다. 켜진 것을 안 뒤에는 1분쯤 내리 못 받아야 꺼진다. 배포로 서버가 다시 켜지는 몇 초에 열어 둔 화면이 닫히지 않게.
- 꺼지면 가린 부품은 바로 사라진다. 쓰던 글이 있는 화면이면 그 글은 가리는 부품 바깥에 둔다.
- 링크로 바로 열리는 화면은 `useFeaturesStatus()`로 `loading`·`known`·`unreachable`을 갈라 까닭을 말한다. 예: `src/app/i/[code].tsx`. 첫 답만 기다리면 될 때는 `useFeaturesReady()`.
