/**
 * 이 기기에 적는 것(AsyncStorage·키체인의 'haru.' 키)과 계정을 지울 때(DELETE /me) 무엇을 함께 지우는지.
 * 새 키를 더하면 셋 중 하나에 넣는다 — server/tests/accountDelete.test.ts가 앱 코드의 'haru.' 키를 모두 찾아 본다.
 * React Native에 기대지 않는다 (서버 시험이 읽는다).
 */

/** 그 계정의 것 — 계정을 지우면 함께 지운다 (나이 구간, 기록·계획 대기열, 캐시, 튜토리얼, 광장·약관 안내를 본 표시, 마지막 테마·장소, 개발용 로그인, 내 캐릭터) */
export const ACCOUNT_LOCAL_KEYS = [
  'haru.consent',
  'haru.record.outbox',
  // 외부 AI로 보내도 되는지 마지막 답 (src/state/aiConsentKeeper.ts)
  'haru.ai.answers',
  'haru.result.unsaved',
  'haru.quests.last',
  'haru.plan.outbox',
  'haru.plan.cache',
  'haru.tutorial.outbox',
  'haru.tutorial.folded',
  'haru.plaza.safetySeen',
  'haru.plaza.regionAsked',
  'haru.terms.seen',
  'haru.terms.last',
  'haru.theme.id',
  'haru.scene.place',
  // 개발용 로그인 열쇠 (개발 서버만, src/api/identity.ts) — 지운 계정에 이었던 로그인이라 함께 지운다
  'haru.devLogin',
  'haru.avatar.current',
  'haru.wardrobe.winter',
  // 웹 로그인 중 제공자 화면에 다녀오는 동안의 state·nonce, 돌아온 주소(웹 sessionStorage) — 돌아오면 바로 지운다 (src/state/login.ts)
  'haru.auth.pending',
  'haru.auth.return',
] as const;

/** 지금 세션(토큰과 계정 id) — 세션이 지운다 (session.signOut → tokenStore clear) */
export const SESSION_LOCAL_KEYS = ['haru.auth.token', 'haru.auth.account', 'haru.auth.session'] as const;

/** 기기에 남기는 것 — 예전에 잃은 다른 계정의 토큰 (계정 연결이 생기면 그 계정을 되찾는 데 쓴다 — tokenStore.ts archive) */
export const DEVICE_LOCAL_KEYS = ['haru.auth.previous'] as const;
