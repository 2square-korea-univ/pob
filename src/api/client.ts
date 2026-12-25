import {
  AdventurePart,
  AdventureResult,
  FeedPost,
  LootItem,
  PrivacyWarning,
  ReactionType,
  ThemeId,
  TitleKey,
  UserProfile,
  WorldArea,
} from '@/types';
import type {
  AgeBand,
  FirstReward,
  NewPlan,
  Plan,
  PlanCheckResult,
  PlanPatch,
  QuestBoard,
  QuestBonus,
  QuestTouch,
  TutorialMark,
  TutorialState,
} from '../../packages/shared/src';

import { askFreshStart } from './freshStart';
import { NetworkError, createSend, userMessage } from './http';
import { createNicknameGuard } from './nicknameGuard';
import { ApiError, createSession } from './session';
import { sessionStore } from './tokenStore';

export { ApiError, NetworkError, userMessage };

/**
 * 하루던전 API 클라이언트.
 * - 베이스 URL은 EXPO_PUBLIC_API_BASE_URL (비밀키는 여기에 절대 넣지 않는다 — LLM 키는 서버 전용)
 * - 익명 토큰은 기기 키체인(웹은 localStorage)에 두어 앱을 다시 켜도 같은 모험가로 이어진다 (tokenStore.ts).
 *   그 토큰의 계정(서버 사용자 id)도 함께 적어 둔다 — 기기에 쌓아 둔 일을 그 계정으로만 보내려고(튜토리얼 대기열).
 * - 토큰이 끝나거나 401이 오면 같은 계정으로 새 토큰을 받는다. 새 익명 계정은 처음 설치했을 때와 서버가 그 토큰을
 *   다시 받지 않는다고 할 때만 만든다 (session.ts). 거절된 토큰은 다른 자리에 남기고, 다른 기기가 이어 쓰는 계정이면
 *   새로 시작하기 전에 안내한다 (freshStart.ts).
 * - 서버가 죽어 있으면 호출부(AppState)가 오프라인 목 모드로 폴백한다.
 */

export const BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ??
  (__DEV__ ? 'http://localhost:8787' : 'https://pob.nobaprotocol.com/api');
const REQUEST_TIMEOUT_MS = 8000;
// 모험 생성은 실제 LLM(local/claude)이 수십 초 걸릴 수 있다 — 서버 측 LLM 타임아웃(최대 120초)
// 이후 mock 폴백 응답까지 기다릴 수 있도록 일반 요청보다 훨씬 길게 잡는다.
const GENERATE_TIMEOUT_MS = 130_000;
/** 서버가 GET /adventures/:id/wait에서 붙잡고 있는 시간과, 그보다 조금 긴 요청 시간 초과 */
const WAIT_HOLD_MS = 20_000;
const WAIT_TIMEOUT_MS = WAIT_HOLD_MS + 8_000;
/** 번역을 채우는 중에 저장·공유하면 서버가 번역이 끝날 때까지(최대 25초) 기다렸다가 보상한다 */
const SETTLE_TIMEOUT_MS = 35_000;
/** 네이티브 로그인 마치기 — 서버가 카카오 코드 바꾸기(8초)와 공개 키 받기(5초)를 이어서 할 수 있다 */
const NATIVE_FINISH_TIMEOUT_MS = 15_000;

/** 서버에 한 번 보낸다 (시간 초과·닿지 않음은 NetworkError, 오류 응답은 ApiError — http.ts). 인증과 토큰 갱신은 session.ts가 한다 */
const send = createSend({ baseUrl: BASE_URL, fetch: (url, init) => fetch(url, init), timeoutMs: REQUEST_TIMEOUT_MS });

// 다른 기기가 이 계정을 이어 쓰고 있어 새로 시작할 때는 먼저 안내를 띄우고 "새로 시작"을 기다린다 (FreshStartNotice)
const session = createSession({ store: sessionStore, send, confirmFreshStart: askFreshStart });

/**
 * 지금 토큰의 계정(서버 사용자 id). 아직 계정이 없거나(처음부터 서버에 닿지 못함),
 * 계정을 적기 전 앱이 남긴 토큰이라 서버에 다시 닿기 전까지 모르면 null.
 */
export function loadStoredAccount(): Promise<string | null> {
  return session.account();
}

const nicknames = createNicknameGuard();
/** 서버에서 받은 프로필을 화면 상태에 올리기 직전에 — 닉네임을 정하기 전에 보낸 요청의 것이면 닉네임만 지금 것으로 */
export const withLatestNickname = nicknames.latest;

export async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean; timeoutMs?: number } = {},
): Promise<T> {
  const sent = nicknames.send();
  return nicknames.receive(await session.call<T>(path, options), sent);
}

// ── 응답 타입 (서버 계약 — docs/API_SPEC.md) ───────────────────

export interface ProfileDelta {
  /** 들어간 경험치 (기록 + 퀘스트 보너스) */
  xpGained: number;
  currencyGained: number;
  /** 이 기록이 달성한 퀘스트 보너스 (저장·공유 응답에만) */
  questBonus?: QuestBonus;
  leveledUp?: boolean;
  level?: number;
  newTitle?: string | null;
}

export interface GenerateResponse {
  adventure: AdventureResult;
  profileDelta: ProfileDelta;
  inventoryDelta: { itemId: string; name: string; quantityAdded: number }[];
  privacyWarnings: PrivacyWarning[];
  /** 이야기를 실제로 쓴 프로바이더. 아직 채우는 중이면(adventure.pending에 story) null */
  generatedBy: 'mock' | 'claude' | 'local' | 'openai' | 'library' | null;
  /** 능력치를 OpenAI·Jev가 정했는지, generatedBy 프로바이더 값으로 넘겼는지 (서버 진단용, 화면에는 쓰지 않음). 채우는 중이면 null */
  statsDecidedBy?: 'openai' | 'jev' | 'fallback' | null;
}

/** GET /entries 한 건 — rawText는 소유자 본인 것만 내려온다 */
export interface EntryResponse {
  id: string;
  date: string;
  rawText: string;
  moodTags: string[];
  activityTags: string[];
  createdAt: string;
  /** 결정기가 정한 기록 종류 (없으면 원문 규칙, docs/GAME_SYSTEM.md 23절) */
  kind?: string;
}

/** POST /me/plans/:id/check — 묻기 답 (docs/API_SPEC.md "계획") */
export interface PlanCheckResponse {
  plan: Plan;
  /** 이미 답한 계획이었다 (다시 보낸 답) — 기록을 새로 만들지 않았다 */
  alreadyChecked?: boolean;
  /** 같은 날 같은 활동 기록에 이어 붙였다 — 새 기록·보상 없음 */
  linked?: boolean;
  /** 이어 붙인 계획에 퀘스트가 걸려 있었다면 그 퀘스트가 움직인 것 (달성 보너스는 서버가 한 번 넣었다) */
  quests?: QuestTouch[];
  /** 새로 남긴 기록의 결과 (보통 기록 흐름) */
  generated?: GenerateResponse;
  /** autoSave로 바로 저장했을 때의 보상 */
  saved?: { adventure: AdventureResult; profileDelta: ProfileDelta | null };
}

/** 로그인 제공자 (서버 /auth/providers). 'dev'는 개발 서버에서만 켜진다 */
export type AuthProvider = 'apple' | 'google' | 'kakao' | 'dev';

export interface AuthProvidersResponse {
  providers: AuthProvider[];
  /** 웹 로그인이 제공자 화면에 싣는 클라이언트 id (Google 웹 클라이언트, Apple Services ID, 카카오 REST API 키) */
  webClientIds?: Partial<Record<Exclude<AuthProvider, 'dev'>, string>>;
  /** 네이티브 앱에서 되는 제공자 (브라우저로 다녀온다) */
  native?: AuthProvider[];
}

/** 로그인했다는 증거 — 제공자가 준 토큰(웹·개발용), 또는 브라우저가 들고 온 표와 이 앱의 secret(네이티브) */
export type LoginProof = { provider: AuthProvider; idToken: string; nonce?: string } | { ticket: string; secret: string };

export interface SignInResponse {
  token: string;
  userId: string;
  profile: UserProfile | null;
}

export interface FirstRewardResponse {
  firstReward: FirstReward;
  profile: UserProfile | null;
}

export interface InviteResponse {
  code: string;
  expiresAt: string;
  /** 초대 링크 (운영 웹 주소가 정해져 있을 때). 없으면 앱이 자기 주소로 만든다 */
  url: string | null;
}

export interface CharacterResponse {
  profile: UserProfile;
  recentUnlocks: { name: string; effect: string }[];
  inventoryPreview: LootItem[];
  worldProgress: WorldArea[];
}

// ── 엔드포인트 ─────────────────────────────────────────────────

export const api = {
  async health() {
    return request<{ ok: boolean; service: string; version: string }>('/health', { auth: false });
  },

  /**
   * 기기의 토큰으로 이어 가고(묵었으면 미리 새로 받는다), 토큰이 없거나 서버가 다시 받지 않는다고 할 때만 익명 계정을 만든다.
   * 단일 비행(single-flight): 동시 호출이 겹쳐도 익명 계정은 하나만 만들어진다.
   * ageBand는 이 기기에서 고른 나이 구간 — 새 계정을 만들 때만 싣는다 (state/consent.ts)
   */
  async ensureSession(deviceName?: string, ageBand?: Exclude<AgeBand, 'under14'>): Promise<UserProfile> {
    const sent = nicknames.send();
    return nicknames.receive({ profile: await session.ensure(deviceName, ageBand) }, sent).profile;
  },

  /** 기능 스위치와 바뀐 약관의 시행 여부 (docs/FEATURES.md) */
  features() {
    return request<unknown>('/features', { auth: false });
  },

  /** 이 기기에 계정(토큰)이 있는지. 서버에 묻지 않는다 */
  hasSession: async () => !!(await session.token()),

  /** 나이 구간 고르기·올리기. 내리면 403 age_downgrade */
  setAge(ageBand: AgeBand) {
    return request<{ ageBand: AgeBand; ageBandSetAt: string }>('/me/age', { method: 'PUT', body: { ageBand } });
  },

  /** 계정 지키기 카드를 지금 띄울지 — 서버가 계정마다 한 번만 true를 준다 */
  claimRecoveryCard() {
    return request<{ show: boolean }>('/me/recovery-card', { method: 'POST' });
  },

  me() {
    return request<{ profile: UserProfile }>('/me');
  },

  /** 옷장에서 갈아입기. 가진 테마가 아니면 403 theme_locked */
  setTheme(themeId: ThemeId) {
    return request<{ profile: UserProfile }>('/me/theme', { method: 'PUT', body: { themeId } });
  },

  /**
   * 닉네임 정하기·바꾸기·되돌리기. 임시 닉네임을 그대로 보내면 "그대로 쓰기"다. 거절의 message는 화면에 그대로 쓴다.
   * from은 고르기 화면이 보여 주던 닉네임 — 이미 고른 뒤에 다시 온 것이면 서버가 바꾸기로 세지 않는다
   */
  async setNickname(nickname: string, from?: string): Promise<UserProfile> {
    const { profile } = await request<{ profile: UserProfile }>('/me/nickname', { method: 'PUT', body: { nickname, from } });
    return nicknames.learn(profile);
  },

  /** 서버의 지금 닉네임 — 정하기의 답을 못 받았을 때 됐는지 본다 */
  async currentNickname(): Promise<UserProfile> {
    const { profile } = await request<{ profile: UserProfile }>('/me', { timeoutMs: 3000 });
    return nicknames.learn(profile);
  },

  /** 지금 쓸 수 있는 닉네임인지 (1분에 10번) */
  nicknameAvailable(nickname: string) {
    return request<{ available: boolean }>(`/nicknames/${encodeURIComponent(nickname)}/available`);
  },

  generateAdventure(input: {
    /** 앱이 정한 새 기록 id (대기열이 다시 보낼 때) — 같은 id로 다시 보내면 서버가 새로 만들지 않고 그 결과를 준다 */
    id?: string;
    rawText: string;
    moodTags: string[];
    activityTags?: string[];
    date: string;
    /** 이 기기에서 쓴 때 (대기열이 다시 보낼 때) — 서버는 지난 7일 안이고 미래가 아니면 이 시각을 기록 시각으로 쓴다 */
    writtenAt?: string;
    /** 쓴 때의 기기 시각 (그날 0시부터 분) — 할 일 기록이 넣는 계획의 시각 */
    localMin?: number;
    /** 외부 AI로 보내기를 거절하고 쓴 글 — 서버에 동의가 남아 있어도 외부로 보내지 않는다 */
    stayHome: boolean;
  }) {
    // early: 경험치·모습에 필요한 것부터 바로 받고, 능력치·판타지 번역은 waitAdventure로 이어 받는다
    return request<GenerateResponse>('/adventures/generate', {
      method: 'POST',
      body: { ...input, locale: 'ko-KR', early: true },
      timeoutMs: GENERATE_TIMEOUT_MS,
    });
  },

  /** pending 중 하나라도 끝나면(또는 서버가 WAIT_HOLD_MS 동안 붙잡은 뒤) 그때의 모험을 준다 */
  waitAdventure(id: string, pending: AdventurePart[]) {
    const query = `pending=${pending.join(',')}&timeoutMs=${WAIT_HOLD_MS}`;
    return request<{ adventure: AdventureResult }>(`/adventures/${id}/wait?${query}`, {
      timeoutMs: WAIT_TIMEOUT_MS,
    });
  },

  /** 내 기록 목록 (윤슬 모습 계산용). 소유자 본인 것만, date 내림차순. */
  listEntries() {
    return request<{ entries: EntryResponse[] }>('/entries');
  },

  listAdventures() {
    return request<{ adventures: AdventureResult[] }>('/adventures');
  },

  getAdventure(id: string) {
    return request<{ adventure: AdventureResult }>(`/adventures/${id}`);
  },

  saveAdventure(id: string) {
    return request<{ adventure: AdventureResult; profileDelta: ProfileDelta | null }>(
      `/adventures/${id}/save`,
      { method: 'POST', timeoutMs: SETTLE_TIMEOUT_MS },
    );
  },

  shareAdventure(id: string) {
    return request<{
      adventure: AdventureResult;
      post: FeedPost | null;
      profileDelta: ProfileDelta | null;
    }>(`/adventures/${id}/share`, { method: 'POST', timeoutMs: SETTLE_TIMEOUT_MS });
  },

  /** 광장에서 내리기 — 카드만 내리고 기록은 나만 보기로 남는다 (보상은 그대로) */
  unshareAdventure(id: string) {
    return request<{ adventure: AdventureResult | null; removed: boolean }>(`/adventures/${id}/share`, {
      method: 'DELETE',
    });
  },

  /**
   * 계정 전체 지우기 — 서버의 기록·사진·광장 글·공유 카드·토큰을 지우고(DELETE /me) 이 기기의 세션도 지운다.
   * 서버에 계정이 생긴 적이 없으면(토큰 없음) 세션만 지운다. 기기의 그 계정 데이터는 src/state/accountDelete.ts가 지운다
   */
  async deleteAccount() {
    if (await session.token()) await request<{ deleted: true }>('/me', { method: 'DELETE' });
    await session.signOut();
  },

  /** 기록 지우기 — 원문·결과·광장 카드와 그 기록이 준 보상이 빠진다. 같은 id를 다시 지워도 200 */
  deleteEntry(id: string) {
    return request<{ deleted: true; already: boolean }>(`/entries/${id}`, { method: 'DELETE' });
  },

  feed() {
    return request<{ posts: FeedPost[] }>('/feed');
  },

  react(postId: string, type: Exclude<ReactionType, 'comment'>) {
    return request<{ post: FeedPost }>(`/feed/${postId}/reactions`, {
      method: 'POST',
      body: { type },
    });
  },

  character() {
    return request<CharacterResponse>('/character');
  },

  /** 튜토리얼 단계 하나(또는 옷장 연출을 봄)를 적는다. 여러 번 보내도 같다 */
  tutorial(mark: TutorialMark) {
    return request<{ tutorial: TutorialState }>('/me/tutorial', { method: 'POST', body: mark });
  },

  /** 퀘스트 판 — 부를 때 서버가 채운다 (튜토리얼 전이면 locked: 'tutorial') */
  quests() {
    return request<QuestBoard>('/me/quests');
  },

  /** 다른 걸로 (하루에 한 번). 오늘 이미 바꿨으면 409 swap_used */
  swapQuest(id: string) {
    return request<QuestBoard>(`/me/quests/${encodeURIComponent(id)}/swap`, { method: 'POST' });
  },

  /** 숨기기 — 그 자리는 내일 채워진다 */
  hideQuest(id: string) {
    return request<QuestBoard>(`/me/quests/${encodeURIComponent(id)}/hide`, { method: 'POST' });
  },

  /** 숨기기 되돌리기 — 오늘 숨긴 것만. 안 되면 409 quest_not_hidden */
  unhideQuest(id: string) {
    return request<QuestBoard>(`/me/quests/${encodeURIComponent(id)}/unhide`, { method: 'POST' });
  },

  /** 계획 (from·to 포함, yyyy-mm-dd) */
  listPlans(from: string, to: string) {
    return request<{ plans: Plan[] }>(`/me/plans?from=${from}&to=${to}`);
  },

  /** 새 계획 — id는 앱이 정한다 (다시 보내도 한 칸) */
  createPlan(plan: NewPlan) {
    // 표시가 없으면 없다고 말한다 — 말하지 않으면 서버는 표시를 모르는 옛 앱으로 보고 이름으로 찾는다
    return request<{ plan: Plan }>('/me/plans', { method: 'POST', body: { ...plan, stayHome: plan.stayHome === true } });
  },

  updatePlan(id: string, patch: PlanPatch) {
    return request<{ plan: Plan }>(`/me/plans/${id}`, { method: 'PATCH', body: patch });
  },

  deletePlan(id: string) {
    return request<{ ok: true }>(`/me/plans/${id}`, { method: 'DELETE' });
  },

  /**
   * 끝난 계획 묻기 답. 그대로 했어·바꿔서 했어는 기록을 만든다(보통 기록 흐름).
   * early: 결과 화면을 띄울 때, autoSave: 대기열에서 다시 보낼 때 (바로 나만 보기로 저장), stayHome은 generateAdventure와 같다
   */
  checkPlan(id: string, body: { result: PlanCheckResult; text?: string; early?: boolean; autoSave?: boolean; stayHome: boolean }) {
    return request<PlanCheckResponse>(`/me/plans/${id}/check`, {
      method: 'POST',
      body,
      timeoutMs: GENERATE_TIMEOUT_MS, // 기록을 만들 수 있다 — 모험 생성과 같다
    });
  },

  // ── 로그인·첫 레벨업 선물·친구 초대 (docs/API_SPEC.md "계정 지키기") ──

  /** 켜진 로그인 — 키가 없는 제공자는 오지 않는다 */
  authProviders() {
    return request<AuthProvidersResponse>('/auth/providers', { auth: false });
  },

  /** 로그인 nonce (되풀이 막기) — 제공자 로그인 요청에 싣고, 받은 토큰과 함께 낸다 */
  authNonce() {
    return request<{ nonce: string; expiresAt: string }>('/auth/nonce', { method: 'POST', auth: false });
  },

  /** 카카오 웹 로그인 — 돌아온 인가 코드를 id_token으로 (서버가 바꾼다) */
  kakaoIdToken(code: string, redirectUri: string) {
    return request<{ idToken: string }>('/auth/kakao/token', { method: 'POST', body: { code, redirectUri }, auth: false });
  },

  /** 네이티브 앱의 로그인 시작 — state는 브라우저로 보내고 secret은 이 앱만 가진다 */
  startNativeLogin(provider: AuthProvider) {
    return request<{ state: string; secret: string; expiresAt: string }>('/auth/native/start', {
      method: 'POST',
      body: { provider },
      auth: false,
    });
  },

  /** 네이티브 앱이 시작한 로그인을 웹 페이지가 마친다 — 앱에 넘길 표를 받는다 */
  finishNativeLogin(state: string, carried: { idToken: string } | { code: string }) {
    return request<{ ticket: string }>('/auth/native/finish', {
      method: 'POST',
      body: { state, ...carried },
      auth: false,
      timeoutMs: NATIVE_FINISH_TIMEOUT_MS,
    });
  },

  /** 지금 계정에 로그인을 잇는다 (기기를 잃어도 그 로그인으로 되찾는다) */
  linkIdentity(proof: LoginProof) {
    return request<{ linked: string[]; already: boolean; profile: UserProfile | null }>('/auth/link', {
      method: 'POST',
      body: proof,
    });
  },

  /** 이어 둔 로그인으로 그 계정에 들어간다 (다른 기기) — 그 계정의 새 토큰. 이어 둔 적 없으면 404 not_linked */
  signInIdentity(proof: LoginProof, deviceName?: string) {
    return request<SignInResponse>('/auth/signin', {
      method: 'POST',
      body: { ...proof, deviceName },
      auth: false,
    });
  },

  /**
   * 들어간 계정의 세션으로 바꾼다 — 지금 세션은 다른 자리에 남긴다 (session.ts adopt).
   * nicknames는 닉네임이 켜졌는지(들어간 계정의 프로필에 닉네임 상태가 실려 왔는지) — 바뀐 약관 시행 전에는 보낼 것이 없다
   */
  async adoptSession(token: string, account: string, { nicknames: on }: { nicknames: boolean }) {
    const left = on ? await session.token() : null;
    await session.adopt({ token, account });
    // 두고 온 계정이 비었으면 서버가 거기서 고른 닉네임을 푼다. 닿지 못하면 그 계정에 남을 뿐이라 기다리지 않는다
    if (left) void request('/me/nickname/release', { method: 'POST', body: { token: left } }).catch(() => {});
  },

  /** 첫 레벨업 선물 열기 — 주머니·코트, 버프권은 로그인 전이면 보관 */
  openFirstReward() {
    return request<FirstRewardResponse>('/me/first-reward/open', { method: 'POST' });
  },

  /** 보관한 버프권 받기 (로그인한 계정만, 아니면 403 login_required) */
  claimXpBoost() {
    return request<FirstRewardResponse>('/me/first-reward/boost', { method: 'POST' });
  },

  /** "연결이 끊겼어요" 안내를 닫았다 — 다시 띄우지 않는다 */
  seeLoginLost() {
    return request<{ loginLost: null }>('/me/login-lost/seen', { method: 'POST' });
  },

  /** 겨울 코트 입기·벗기 */
  wearCoat(worn: boolean) {
    return request<{ firstReward: FirstReward }>('/me/first-reward/coat', { method: 'PUT', body: { worn } });
  },

  createInvite() {
    return request<InviteResponse>('/invites', { method: 'POST' });
  },

  previewInvite(code: string) {
    return request<{ inviterName: string; expiresAt: string; already: boolean }>(`/invites/${encodeURIComponent(code)}`);
  },

  acceptInvite(code: string) {
    return request<{ inviterName: string; already: boolean }>(`/invites/${encodeURIComponent(code)}/accept`, {
      method: 'POST',
    });
  },

  friends() {
    return request<{ friends: { name: string; since: string }[] }>('/friends');
  },

  inventory() {
    return request<{
      currency: { stardust: number; memoryStones: number };
      items: LootItem[];
      /** 모은 칭호를 그 사용자 테마 문구로 (옛 앱용) */
      titles: string[];
      /** 모은 칭호 키 (칸 또는 옛 칭호 문장) — 앱은 이것을 지금 테마로 그린다 */
      titleKeys: TitleKey[];
    }>('/inventory');
  },
};
