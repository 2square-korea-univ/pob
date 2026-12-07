import AsyncStorage from '@react-native-async-storage/async-storage';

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

/**
 * 하루던전 API 클라이언트.
 * - 베이스 URL은 EXPO_PUBLIC_API_BASE_URL (비밀키는 여기에 절대 넣지 않는다 — LLM 키는 서버 전용)
 * - 익명 토큰은 AsyncStorage에 보관해 앱 재시작 후에도 같은 모험가로 이어진다.
 *   그 토큰의 계정(서버 사용자 id)도 함께 적어 둔다 — 기기에 쌓아 둔 일을 그 계정으로만 보내려고(튜토리얼 대기열).
 * - 서버가 죽어 있으면 호출부(AppState)가 오프라인 목 모드로 폴백한다.
 */

export const BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:8787';
const TOKEN_KEY = 'haru.auth.token';
const ACCOUNT_KEY = 'haru.auth.account';
const REQUEST_TIMEOUT_MS = 8000;
// 모험 생성은 실제 LLM(local/claude)이 수십 초 걸릴 수 있다 — 서버 측 LLM 타임아웃(최대 120초)
// 이후 mock 폴백 응답까지 기다릴 수 있도록 일반 요청보다 훨씬 길게 잡는다.
const GENERATE_TIMEOUT_MS = 130_000;
/** 서버가 GET /adventures/:id/wait에서 붙잡고 있는 시간과, 그보다 조금 긴 요청 시간 초과 */
const WAIT_HOLD_MS = 20_000;
const WAIT_TIMEOUT_MS = WAIT_HOLD_MS + 8_000;
/** 번역을 채우는 중에 저장·공유하면 서버가 번역이 끝날 때까지(최대 25초) 기다렸다가 보상한다 */
const SETTLE_TIMEOUT_MS = 35_000;

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

let cachedToken: string | null = null;
let cachedAccount: string | null = null;
let sessionInFlight: Promise<UserProfile> | null = null;

export async function loadStoredToken(): Promise<string | null> {
  if (cachedToken) return cachedToken;
  cachedToken = await AsyncStorage.getItem(TOKEN_KEY);
  return cachedToken;
}

/**
 * 지금 토큰의 계정(서버 사용자 id). 아직 계정이 없거나(처음부터 서버에 닿지 못함),
 * 계정을 적기 전 앱이 남긴 토큰이라 서버에 다시 닿기 전까지 모르면 null.
 */
export async function loadStoredAccount(): Promise<string | null> {
  if (cachedAccount) return cachedAccount;
  cachedAccount = await AsyncStorage.getItem(ACCOUNT_KEY);
  return cachedAccount;
}

async function storeAccount(account: string) {
  cachedAccount = account;
  await AsyncStorage.setItem(ACCOUNT_KEY, account);
}

async function storeToken(token: string, account: string) {
  cachedToken = token;
  cachedAccount = account;
  await AsyncStorage.multiSet([
    [TOKEN_KEY, token],
    [ACCOUNT_KEY, account],
  ]);
}

/** 로그아웃·세션 유실 — 토큰과 그 계정을 함께 잊는다 */
export async function clearToken() {
  cachedToken = null;
  cachedAccount = null;
  await AsyncStorage.multiRemove([TOKEN_KEY, ACCOUNT_KEY]);
}

export async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean; timeoutMs?: number } = {},
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (options.auth !== false) {
      const token = await loadStoredToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(`${BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) {
      let code = 'http_error';
      let message = `요청 실패 (${res.status})`;
      try {
        const data = (await res.json()) as { error?: { code?: string; message?: string } };
        code = data.error?.code ?? code;
        message = data.error?.message ?? message;
      } catch {
        // JSON이 아닌 에러 응답 — 기본 메시지 유지
      }
      throw new ApiError(code, message, res.status);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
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
   * 저장된 토큰이 있으면 재사용, 없으면 익명 계정을 만든다.
   * 단일 비행(single-flight): 동시 호출이 겹쳐도 익명 계정은 하나만 만들어진다.
   */
  ensureSession(deviceName?: string): Promise<UserProfile> {
    if (!sessionInFlight) {
      sessionInFlight = (async () => {
        const token = await loadStoredToken();
        if (token) {
          try {
            const me = await request<{ profile: UserProfile }>('/me');
            // 계정을 적기 전 앱이 남긴 토큰이면 여기서 채운다
            if (cachedAccount !== me.profile.id) await storeAccount(me.profile.id);
            return me.profile;
          } catch (error) {
            if (error instanceof ApiError && error.status === 401) {
              await clearToken(); // 만료/유실 → 새 익명 계정
            } else {
              throw error;
            }
          }
        }
        const created = await request<{ token: string; profile: UserProfile }>('/auth/anonymous', {
          method: 'POST',
          body: { deviceName },
          auth: false,
        });
        await storeToken(created.token, created.profile.id);
        return created.profile;
      })().finally(() => {
        sessionInFlight = null;
      });
    }
    return sessionInFlight;
  },

  me() {
    return request<{ profile: UserProfile }>('/me');
  },

  /** 옷장에서 갈아입기. 가진 테마가 아니면 403 theme_locked */
  setTheme(themeId: ThemeId) {
    return request<{ profile: UserProfile }>('/me/theme', { method: 'PUT', body: { themeId } });
  },

  generateAdventure(input: {
    rawText: string;
    moodTags: string[];
    activityTags?: string[];
    date: string;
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

  /** 계획 (from·to 포함, yyyy-mm-dd) */
  listPlans(from: string, to: string) {
    return request<{ plans: Plan[] }>(`/me/plans?from=${from}&to=${to}`);
  },

  /** 새 계획 — id는 앱이 정한다 (다시 보내도 한 칸) */
  createPlan(plan: NewPlan) {
    return request<{ plan: Plan }>('/me/plans', { method: 'POST', body: plan });
  },

  updatePlan(id: string, patch: PlanPatch) {
    return request<{ plan: Plan }>(`/me/plans/${id}`, { method: 'PATCH', body: patch });
  },

  deletePlan(id: string) {
    return request<{ ok: true }>(`/me/plans/${id}`, { method: 'DELETE' });
  },

  /**
   * 끝난 계획 묻기 답. 그대로 했어·바꿔서 했어는 기록을 만든다(보통 기록 흐름).
   * early: 결과 화면을 띄울 때, autoSave: 대기열에서 다시 보낼 때 (바로 나만 보기로 저장)
   */
  checkPlan(id: string, body: { result: PlanCheckResult; text?: string; early?: boolean; autoSave?: boolean }) {
    return request<PlanCheckResponse>(`/me/plans/${id}/check`, {
      method: 'POST',
      body,
      timeoutMs: GENERATE_TIMEOUT_MS, // 기록을 만들 수 있다 — 모험 생성과 같다
    });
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
