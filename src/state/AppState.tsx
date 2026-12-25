import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState as RNAppState, Platform } from 'react-native';

import { api, ApiError, EntryResponse, loadStoredAccount, request, userMessage, withLatestNickname } from '@/api/client';
import { NICKNAME_COPY } from '@/components/nickname/nicknameCopy';
import { minuteNow } from '@/components/plan/model';
import { INITIAL_PROFILE, isDemoRecord, seedAdventures, seedHeroRecords } from '@/data/mockData';
import { generateAdventureFromEntry } from '@/services/adventureEngine';
import {
  computeFatigue,
  computeHeroMood,
  computeHeroMoodChange,
  hasRecoveryDrop,
  HeroMood,
  HeroMoodResult,
  HeroRecord,
  recoveryRoll,
  withRecoveryDrop,
} from '@/services/heroMood';
import { sanitizeForSharing } from '@/services/privacy';
import { AdventureResult, DailyEntry, FeedPost, ThemeId, UserProfile } from '@/types';
import { todayIso } from '@/utils/date';
import { refusalUnsaved } from './aiConsentKeeper';
import { ageForNewAccount, isAgeDenied, isAgeUnasked, isRejected, noteProfileAge, saveAge, sendPickedAge, shareOrKeep } from './consent';
import { useNewTerms } from './Features';
import {
  newRecordId,
  parsePendingRecordJobs,
  pendingRecordJobsFor,
  queueRecordJob,
  RECORD_QUEUE_KEY,
  type PendingRecordJob,
  type RecordAction,
  type RecordJob,
  withoutRecordJob,
  withQueuedAdventures,
  withQueuedRecords,
} from './recordQueue';
import { forgetUnsaved, rememberUnsaved, settleUnsaved, type SettleOutcome } from './unsavedResults';
import {
  type AgeBand,
  getThemeText,
  isEntryKind,
  isLootId,
  isStarterRecord,
  isUndoneKind,
  lootKindOf,
  recoversFromTired,
  rollLoot,
  type Skill,
  skillBook,
  skillGainsFor,
  streakDays,
  titleKeyOf,
  titleText,
  withFirstRecordLoot,
} from '../../packages/shared/src';

/**
 * 전역 상태 — 서버 연동 + 오프라인 폴백.
 *
 * 동작 모드:
 * - online : 하루던전 API 서버가 데이터의 진실 공급원. 생성/저장/공유/리액션이 서버로 간다.
 * - offline: 서버에 닿지 못하면 로컬 목 데이터 + 공용 엔진으로 데모가 계속 굴러간다.
 *
 * LLM API 키는 어느 모드에서도 앱에 존재하지 않는다 — 생성은 항상 서버(또는 로컬 목 엔진).
 */

export type ConnectionMode = 'connecting' | 'online' | 'offline';

/**
 * 모습 계산용 기록(heroRecords)의 상태.
 * - loading: 서버에서 아직 못 받음 (빈 배열)
 * - ready: 서버 GET /entries 그대로
 * - error: 온라인인데 GET /entries 실패 (빈 배열 — 데모 기록을 섞지 않는다)
 * - demo: 오프라인 데모 기록 + 이번 세션 기록
 */
export type HeroRecordsStatus = 'loading' | 'ready' | 'error' | 'demo';

/** 방금 만든 기록으로 윤슬 모습이 어떻게 바뀌었는지 — 기록 결과 화면의 모습 바뀜 연출용 */
export interface MoodChange {
  adventureId: string;
  from: HeroMood;
  to: HeroMood;
}

function entryToRecord(entry: EntryResponse): HeroRecord {
  return {
    id: entry.id,
    date: entry.date,
    createdAt: entry.createdAt,
    rawText: entry.rawText,
    tags: [...entry.moodTags, ...entry.activityTags],
    // 결정기가 정한 기록 종류 — 없으면 원문 규칙 (docs/GAME_SYSTEM.md 23절)
    ...(isEntryKind(entry.kind) ? { kind: entry.kind } : {}),
  };
}

/** 앞 목록을 기준으로, 뒤 목록에만 있는 기록(이번 세션에 만든 것)을 덧붙인다 */
function mergeRecords(base: HeroRecord[], extra: HeroRecord[]): HeroRecord[] {
  const ids = new Set(base.map((r) => r.id));
  return [...base, ...extra.filter((r) => !ids.has(r.id))];
}

interface AppState {
  mode: ConnectionMode;
  /** 오프라인일 때 서버에 다시 닿아 본다. 닿으면 online이 되고 true */
  reconnect: () => Promise<boolean>;
  account: string | null;
  profile: UserProfile;
  adventures: AdventureResult[];
  feedPosts: FeedPost[];
  /** 방금 생성되어 아직 저장/공유되지 않은 결과 */
  pendingAdventure: AdventureResult | null;
  /** 서버 /character가 내려준 "최근 해금" — 오프라인이거나 아직 못 불러왔으면 null */
  recentUnlocks: { name: string; effect: string }[] | null;
  toast: string | null;
  /** 윤슬 모습 계산에 쓰는 최근 기록 (online: GET /entries, offline: 데모 기록 + 이번 세션 기록) */
  heroRecords: HeroRecord[];
  heroRecordsStatus: HeroRecordsStatus;
  /** 지금 윤슬 모습 — 그림과 제안만 바꾼다. 경험치·능력치와는 무관. */
  heroMood: HeroMoodResult;
  /** heroMood를 잰 시각 (밀리초) — 다른 화면이 모습을 다시 셀 때 같은 시각을 쓴다 (피로도가 시간에 따라 내려간다) */
  moodNow: number;
  /**
   * 지금 피로도 0~100. 모습과 같은 기록·시각으로 이 기기에서 계산한 값(heroMood.facts.fatigue)이고,
   * 기록 목록을 못 받았으면 서버 프로필 값, 그것도 없으면(연결 중) null
   */
  fatigue: number | null;
  /**
   * 숙련도 — 일지 기록(저장한 기록)의 숙련 경험치를 서버와 같은 함수(skillBook)로 센 값. 많이 자란 순.
   * 저장하면 바로 늘고, 서버에 닿지 못해도 이 기기에서 같은 사전으로 만든 기록으로 센다 (GAME_SYSTEM 21절)
   */
  skills: Skill[];
  /** 마지막으로 만든 기록의 모습 바뀜 (기록 결과 화면이 adventureId로 맞춰 본다) */
  lastMoodChange: MoodChange | null;
  /** 가방에 막 들어온 전리품 id — 캐릭터 선반·가방에 표시하고, 가방을 열면 지운다 */
  freshLootIds: string[];
  clearFreshLoot: () => void;

  /**
   * 한 줄로 기록 결과를 만든다 (서버 우선, 닿지 못하면 이 기기에서).
   * firstRecord: 튜토리얼 첫 기록이면 이 기기에서 만들 때도 전리품을 하나 보장한다 — 서버는 자기 진행으로 정한다
   * consent: 쓸 때의 외부 AI 동의 — 쌓였다가 나중에 보낼 때도 그대로 따라간다. 없으면 이 글은 외부로 가지 않는다
   */
  generateAdventure: (
    rawText: string,
    moodTagIds: string[],
    attachmentCount: number,
    options?: { firstRecord?: boolean; consent?: string | null },
  ) => Promise<AdventureResult>;
  /**
   * 서버가 이미 만든 기록 결과를 결과 화면에 띄운다 — 계획 "그대로 했어·바꿔서 했어"(POST /me/plans/:id/check).
   * 한 줄로 만든 결과와 같게 모습 바뀜·늦게 오는 번역을 따라간다. tags는 그 기록의 activityTags
   */
  openServerResult: (adventure: AdventureResult, rawText: string, tags: string[]) => void;
  /** 서버에서 프로필·일지·기록을 다시 받는다 (오프라인 대기열이 기록을 남긴 뒤). 오프라인이면 아무것도 안 한다 */
  refresh: () => Promise<void>;
  findAdventure: (id: string) => AdventureResult | undefined;
  savePrivate: (id: string) => void;
  /** 광장에 올리기 — sanitize된 판타지 요약만 나간다. 원문은 절대 나가지 않는다. */
  shareToPlaza: (id: string) => void;
  /** 광장에서 내리기 — 카드만 내리고 기록은 나만 보기로 남긴다 (보상은 그대로). 됐으면 true */
  unshareRecord: (adventureId: string) => Promise<boolean>;
  /**
   * 기록 지우기 — 원문·결과·광장 카드와 그 기록이 준 보상이 빠진다 (docs/GAME_SYSTEM.md 22절). 서버에 닿아야 한다.
   * 됐으면 true, 아니면 안내를 띄우고 false
   */
  deleteRecord: (entryId: string) => Promise<boolean>;
  refreshCharacter: () => Promise<void>;
  refreshInventory: () => Promise<void>;
  /**
   * 옷장에서 갈아입기 (가진 테마만). 화면은 바로 바뀌고 서버에 보낸다. 서버에 닿지 못하면 이 세션 안에서
   * 다시 보낸다. 서버가 거절하면(잠김) 되돌리고 false
   */
  changeTheme: (themeId: ThemeId) => Promise<boolean>;
  /** 나이 구간 고르기·올리기 (서버에 닿아야 한다). 안 되면 던진다 */
  chooseAge: (band: AgeBand) => Promise<void>;
  /**
   * 닉네임 정하기·바꾸기·되돌리기. 겹치는지는 서버만 알아서 서버에 닿아야 한다.
   * 됐으면 프로필과 내 광장 카드의 이름을 바꾸고 null, 아니면 화면에 보일 한 줄
   */
  changeNickname: (nickname: string, shown?: string) => Promise<string | null>;
  showToast: (message: string) => void;
  dismissToast: () => void;
}

const AppStateContext = createContext<AppState | null>(null);

/** 화면이 떠 있는 동안 모습(피로도)을 다시 재는 간격 */
const MOOD_CLOCK_MS = 30 * 60 * 1000;
/** 오프라인일 때 서버에 다시 닿았는지 보는 간격 (앱으로 돌아올 때도 본다) */
const RECONNECT_MS = 60_000;
/** 다시 닿았는지 보는 GET /health의 시간 초과 — 오프라인에서 기록을 쓸 때도 먼저 본다 */
const PROBE_TIMEOUT_MS = 3000;

/** 광장 이야기. 나이로 닫힌 광장이면 빈 목록 — 그것 때문에 앱이 오프라인으로 넘어가지 않게 */
const loadFeed = () =>
  api.feed().catch((error: unknown) => {
    if (isAgeDenied(error)) return { posts: [] };
    throw error;
  });

/** 세션을 잇는다. 새 계정을 만들어야 하면 이 기기에서 고른 나이 구간을 싣는다 */
const ensureSession = async () => api.ensureSession(undefined, await ageForNewAccount(AsyncStorage));

type RetryJob = { adventureId: string; action: 'save' | 'share' };

/**
 * 세션 스냅숏 — 같은 JS 세션 안에서 Provider가 다시 올라오면 이 상태로 이어 간다.
 * 웹에서 결과 화면에서 브라우저 뒤로 가기를 누르면, expo-router가 첫 방문 때 남긴 기록(경로 키가 없는 상태)으로
 * 루트를 다시 세워(resetRoot) 루트 레이아웃과 이 Provider가 통째로 내려갔다 올라온다. 그때 오프라인 기록과
 * 방금 바뀐 모습을 잃지 않게 붙잡아 둔다. 앱을 새로 열면 비어 있다.
 */
interface SessionSnapshot {
  mode: ConnectionMode;
  profile: UserProfile;
  adventures: AdventureResult[];
  feedPosts: FeedPost[];
  pendingAdventure: AdventureResult | null;
  heroRecords: HeroRecord[];
  heroRecordsStatus: HeroRecordsStatus;
  lastMoodChange: MoodChange | null;
  freshLootIds: string[];
  pendingSource: 'server' | 'local';
  retryQueue: RetryJob[];
  pendingTheme: ThemeId | null;
  recordQueue: PendingRecordJob[];
  account: string | null;
}
let session: SessionSnapshot | null = null;

/** 계정을 지운 뒤 — 다시 올라오는 Provider가 지운 계정의 상태로 이어 가지 않게 스냅숏을 버린다 */
export function forgetAppSnapshot() {
  session = null;
}

/**
 * 저장 전으로 남은 기록 하나를 나만 보기로 저장한다 (unsavedResults). 서버 save는 처음 한 번만 보상하므로
 * profileDelta가 있으면 이번에 저장한 것이다. 받지 않는 요청(없는 기록·남의 기록)은 다시 보내도 소용없어 'done'.
 */
async function saveOnServer(id: string): Promise<SettleOutcome> {
  try {
    const res = await api.saveAdventure(id);
    return res.profileDelta ? 'saved' : 'done';
  } catch (error) {
    return isRejected(error) ? 'done' : 'unreached';
  }
}

/** 서버 프로필이 오기 전의 프로필 — 테마는 기기에 적어 둔 마지막 테마로 (첫 화면 깜빡임 막기) */
function startingProfile(themeId: ThemeId | null | undefined): UserProfile {
  if (!themeId) return INITIAL_PROFILE;
  return {
    ...INITIAL_PROFILE,
    themeId,
    ownedThemeIds: [...new Set([...INITIAL_PROFILE.ownedThemeIds, themeId])],
  };
}

export function AppStateProvider({
  initialThemeId,
  children,
}: {
  /** 기기에 적어 둔 마지막 테마 (스플래시 동안 읽은 값) */
  initialThemeId?: ThemeId | null;
  children: React.ReactNode;
}) {
  const [restored] = useState(() => session);
  const [mode, setMode] = useState<ConnectionMode>(restored?.mode ?? 'connecting');
  const [profile, setProfileState] = useState<UserProfile>(
    () => restored?.profile ?? startingProfile(initialThemeId),
  );
  /** 갈아입었지만 아직 서버에 닿지 않은 테마 — 서버 프로필을 받아도 이 테마를 지킨다 */
  const pendingTheme = useRef<ThemeId | null>(restored?.pendingTheme ?? null);
  const setProfile = useCallback((next: UserProfile | ((prev: UserProfile) => UserProfile)) => {
    setProfileState((prev) => {
      const p = withLatestNickname(typeof next === 'function' ? next(prev) : next);
      const keep = pendingTheme.current;
      return keep && p.themeId !== keep ? { ...p, themeId: keep } : p;
    });
  }, []);
  const [adventures, setAdventures] = useState<AdventureResult[]>(restored?.adventures ?? []);
  /** 광장 이야기 (서버가 sanitize한 요약). 광장은 이 중 내 것(isMine)만 보여 준다 */
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>(restored?.feedPosts ?? []);
  const [pendingAdventure, setPendingAdventure] = useState<AdventureResult | null>(
    restored?.pendingAdventure ?? null,
  );
  const [recentUnlocks, setRecentUnlocks] = useState<{ name: string; effect: string }[] | null>(
    null,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [heroRecords, setHeroRecords] = useState<HeroRecord[]>(restored?.heroRecords ?? []);
  const [heroRecordsStatus, setHeroRecordsStatus] = useState<HeroRecordsStatus>(
    restored?.heroRecordsStatus ?? 'loading',
  );
  const [lastMoodChange, setLastMoodChange] = useState<MoodChange | null>(restored?.lastMoodChange ?? null);
  const [freshLootIds, setFreshLootIds] = useState<string[]>(restored?.freshLootIds ?? []);
  /** 저장·공유로 가방에 들어간 전리품을 "새로 들어옴"으로 */
  const markFresh = useCallback((result: AdventureResult) => {
    const ids = result.loot.map((l) => l.id);
    if (ids.length > 0) setFreshLootIds((prev) => [...new Set([...ids, ...prev])]);
  }, []);
  const clearFreshLoot = useCallback(() => setFreshLootIds([]), []);
  /** 번역(=전리품)이 오기 전에 저장·공유한 기록 — 번역이 오면 그 전리품을 "새로 들어옴"으로 */
  const freshOnStory = useRef(new Set<string>());
  const markFreshWhenStory = useCallback(
    (result: AdventureResult) => {
      if (result.pending?.includes('story')) freshOnStory.current.add(result.id);
      else markFresh(result);
    },
    [markFresh],
  );

  // 피로도는 시간이 지나면 내려가서, 모습은 지금 시각으로 잰다. 기록이 바뀌거나 앱으로 돌아오거나 30분마다 다시 잰다
  const [moodNow, setMoodNow] = useState(() => Date.now());
  const tickMood = useCallback(() => setMoodNow(Date.now()), []);
  useEffect(() => {
    const timer = setInterval(tickMood, MOOD_CLOCK_MS);
    const sub = RNAppState.addEventListener('change', (state) => {
      if (state === 'active') tickMood();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [tickMood]);

  /** 서버에 닿지 못할 때 이 기기에서 쓴 기록 (recordQueue.ts) — 기기에 적어 두고 다시 닿으면 보낸다 */
  const [recordQueue, setRecordQueueState] = useState<PendingRecordJob[]>(restored?.recordQueue ?? []);
  const recordQueueRef = useRef(recordQueue);
  /** 지금 토큰의 계정 — 대기열에서 이 계정 것만 보여 주고 보낸다 */
  const [account, setAccount] = useState<string | null>(restored?.account ?? null);
  const setRecordQueue = useCallback((update: (prev: PendingRecordJob[]) => PendingRecordJob[]) => {
    const next = update(recordQueueRef.current);
    recordQueueRef.current = next;
    setRecordQueueState(next);
    AsyncStorage.setItem(RECORD_QUEUE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);
  /** 기기에 적힌 대기열을 한 번 읽는다 — 쓰기 전에 기다려서 읽기 전에 덮어쓰지 않게 */
  const queueLoaded = useRef<Promise<void> | null>(restored ? Promise.resolve() : null);
  const loadRecordQueue = useCallback(() => {
    if (!queueLoaded.current) {
      queueLoaded.current = AsyncStorage.getItem(RECORD_QUEUE_KEY)
        .then((raw) => {
          const stored = parsePendingRecordJobs(raw);
          if (stored.length > 0) setRecordQueue((prev) => prev.reduce((q, p) => queueRecordJob(q, p.account, p.job), stored));
        })
        .catch(() => {});
    }
    return queueLoaded.current;
  }, [setRecordQueue]);
  const enqueueRecord = useCallback(
    async (job: RecordJob) => {
      await loadRecordQueue();
      const owner = await loadStoredAccount().catch(() => null);
      setRecordQueue((prev) => queueRecordJob(prev, owner, job));
    },
    [loadRecordQueue, setRecordQueue],
  );
  /** 방금 이 기기에서 만든 결과의 대기열 일 — 대기열에 적히기 전에 공유를 눌러도 공유로 올리게 */
  const pendingLocalJob = useRef<RecordJob | null>(null);
  const queuedJobs = useMemo(
    () => pendingRecordJobsFor(recordQueue, account).map((p) => p.job),
    [recordQueue, account],
  );
  // 화면에 보이는 일지·모습 기록 = 서버(또는 데모) 목록 + 못 보낸 기록. 결과 화면에 떠 있는 기록은 고른 뒤에 일지에 든다
  const visibleAdventures = useMemo(
    () =>
      withQueuedAdventures(
        adventures,
        queuedJobs.filter((job) => job.adventure.id !== pendingAdventure?.id),
      ),
    [adventures, queuedJobs, pendingAdventure?.id],
  );
  const visibleHeroRecords = useMemo(() => withQueuedRecords(heroRecords, queuedJobs), [heroRecords, queuedJobs]);
  /** 늦게 오는 기록 종류(applyLate)가 모습 바뀜을 다시 셀 때 읽는다 */
  const heroRecordsRef = useRef(visibleHeroRecords);
  useEffect(() => {
    heroRecordsRef.current = visibleHeroRecords;
  }, [visibleHeroRecords]);
  const heroMood = useMemo(
    () => computeHeroMood({ records: visibleHeroRecords, today: todayIso(), now: moodNow }),
    [visibleHeroRecords, moodNow],
  );
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** pending 결과의 출처 — 서버 생성이면 save/share도 서버로 보낸다 */
  const pendingSource = useRef<'server' | 'local'>(restored?.pendingSource ?? 'local');
  /**
   * 세션 내 저장/공유 재시도 큐 — save/share가 서버에 닿지 못했을 때 여기 쌓인다.
   * 앱을 재시작하면 큐는 사라지지만 기록 id는 저장 전 목록(unsavedResults)에 남아, 다음에 열 때 나만 보기로 저장한다
   * (밀린 공유는 공유하지 않는다 — 자동 공개 금지). 서버 save/share는 멱등이라 재시도는 안전하다.
   */
  const retryQueue = useRef<RetryJob[]>(restored?.retryQueue ?? []);
  /** 저장 전 기록 목록(unsavedResults) 읽고 쓰기를 차례대로 — 적기와 지우기가 엇갈리지 않게 */
  const unsavedChain = useRef<Promise<unknown>>(Promise.resolve());
  const withUnsaved = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const next = unsavedChain.current.then(work);
    unsavedChain.current = next.catch(() => undefined);
    return next;
  }, []);
  /** 서버가 저장·공유를 받아 줬다 — 다음에 앱을 열 때 다시 저장하러 가지 않는다 */
  const markSettled = useCallback(
    (id: string) => void withUnsaved(() => forgetUnsaved(AsyncStorage, id)).catch(() => undefined),
    [withUnsaved],
  );

  const showToast = useCallback((message: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  /** 결과 화면에 떠 있는 기록 — 대기열을 보낼 때 고르기 전인 것은 건너뛴다 */
  const openResultId = useRef<string | null>(restored?.pendingAdventure?.id ?? null);
  useEffect(() => {
    openResultId.current = pendingAdventure?.id ?? null;
  }, [pendingAdventure]);

  /**
   * 이 기기에서 쓴 기록을 서버에 보낸다 (차례대로, 한 번에 하나). 같은 id로 서버가 만들고 고른 대로 저장·공유한다.
   * 서버가 받지 않는 것(4xx)은 버리고, 닿지 못하면 멈춘다 — 남은 것은 다음에. 다 보내면 프로필·일지·광장을 다시 받고
   * 그다음에 대기열에서 뺀다(그사이 일지에서 잠깐 사라지지 않게. 다시 받지 못하면 남겨 둔다 — 다시 보내도 하나다).
   * 앱이 서버 데이터를 먼저 보여 준 뒤에 돈다 — 번역이 붙으면 한 건에 몇 초씩 걸려서.
   */
  const sendingRecords = useRef<Promise<void> | null>(null);
  const sendQueuedRecords = useCallback(
    (owner: string): Promise<void> => {
      if (sendingRecords.current) return sendingRecords.current;
      sendingRecords.current = (async () => {
        await loadRecordQueue();
        const sent: string[] = [];
        let kept = 0;
        for (const { job } of pendingRecordJobsFor(recordQueueRef.current, owner)) {
          if (job.adventure.id === openResultId.current) continue;
          try {
            const res = await api.generateAdventure({
              id: job.entryId,
              rawText: job.rawText,
              moodTags: job.moodTags,
              date: job.date,
              writtenAt: job.createdAt,
              localMin: minuteNow(new Date(job.createdAt)),
              consent: (await refusalUnsaved(AsyncStorage, owner)) ? null : (job.consent ?? null),
            });
            const save = () => api.saveAdventure(res.adventure.id);
            if (job.action !== 'share') await save();
            else if ((await shareOrKeep(() => api.shareAdventure(res.adventure.id), save)) === 'kept') kept += 1;
            sent.push(job.entryId);
          } catch (error) {
            if (!isRejected(error)) break;
            setRecordQueue((prev) => withoutRecordJob(prev, job.entryId));
          }
        }
        if (sent.length === 0) return;
        try {
          const [me, advRes, feedRes, entryRes] = await Promise.all([
            api.me(),
            api.listAdventures(),
            loadFeed(),
            api.listEntries().catch(() => null),
          ]);
          setProfile(me.profile);
          setAdventures(advRes.adventures);
          setFeedPosts(feedRes.posts);
          if (entryRes) {
            setHeroRecords(entryRes.entries.map(entryToRecord));
            setHeroRecordsStatus('ready');
            tickMood();
          }
        } catch {
          return;
        }
        setRecordQueue((prev) => prev.filter((p) => !sent.includes(p.job.entryId)));
        showToast(
          kept > 0
            ? '못 보낸 기록을 일지에 보냈어요. 광장에는 올리지 않고 나만 보기로 남겼어요'
            : `연결되어 못 보낸 기록 ${sent.length}개를 일지에 보냈어요`,
        );
      })().finally(() => {
        sendingRecords.current = null;
      });
      return sendingRecords.current;
    },
    [loadRecordQueue, setRecordQueue, setProfile, tickMood, showToast],
  );

  /**
   * 서버에 붙는다 — 세션 → 지난번 저장 전 기록(unsavedResults) → 목록 받기. 앱을 열 때와 오프라인에서 다시 닿았을 때
   * 같이 쓴다. 닿지 못하면 던진다. 이 기기에서 쓴 기록(recordQueue)은 화면을 바꾼 뒤에 보낸다(applyConnected)
   */
  const connect = useCallback(async () => {
    let serverProfile = await sendPickedAge(AsyncStorage, await ensureSession(), api.setAge);
    await noteProfileAge(AsyncStorage, serverProfile);
    const owner = await loadStoredAccount().catch(() => null);
    const settled = owner ? await settleUnsaved(AsyncStorage, owner, saveOnServer, withUnsaved).catch(() => 0) : 0;
    if (settled > 0) serverProfile = (await api.me()).profile;
    const [advRes, feedRes, entryRes] = await Promise.all([
      api.listAdventures(),
      loadFeed(),
      api.listEntries().catch(() => null), // 모습 계산용 — 실패해도 앱은 뜬다
    ]);
    return { owner, serverProfile, advRes, feedRes, entryRes, settled };
  }, [withUnsaved]);

  /** 받은 서버 데이터로 바꾸고 online으로. replace면 오프라인 데모 기록을 걷어 낸다. 그다음 못 보낸 기록을 보낸다 */
  const applyConnected = useCallback(
    (data: Awaited<ReturnType<typeof connect>>, replace: boolean) => {
      setAccount(data.owner);
      setProfile(data.serverProfile);
      setAdventures(data.advRes.adventures);
      setFeedPosts(data.feedRes.posts);
      if (data.entryRes) {
        const records = data.entryRes.entries.map(entryToRecord);
        // 연결 중에 서버로 만든 기록이 있으면 그대로 둔다 (응답이 그 전 시점일 수 있다)
        setHeroRecords((prev) => (replace ? records : mergeRecords(records, prev)));
        setHeroRecordsStatus('ready');
        tickMood();
      } else {
        setHeroRecords((prev) => (replace ? [] : prev));
        setHeroRecordsStatus('error');
      }
      setMode('online');
      if (data.settled > 0) showToast('지난번 기록을 일지에 나만 보기로 저장했어요');
      if (data.owner) void sendQueuedRecords(data.owner).catch(() => undefined);
    },
    [setProfile, tickMood, showToast, sendQueuedRecords],
  );

  // ── 부트스트랩: 익명 세션 → 서버 데이터 로드, 실패 시 오프라인 목 모드 ──
  //    스냅숏으로 다시 올라왔으면 이미 받은 상태로 이어 간다 (연결 중이었으면 다시 연결한다)
  const resumed = restored !== null && restored.mode !== 'connecting';
  useEffect(() => {
    if (resumed) return;
    let cancelled = false;
    void loadRecordQueue();
    (async () => {
      try {
        const data = await connect();
        if (cancelled) return;
        applyConnected(data, false);
      } catch {
        if (cancelled) return;
        setAccount(await loadStoredAccount().catch(() => null));
        setMode('offline');
        setAdventures((prev) => [...prev, ...seedAdventures(todayIso())]);
        setHeroRecords((prev) => mergeRecords(seedHeroRecords(todayIso()), prev));
        setHeroRecordsStatus('demo');
        tickMood();
        showToast('서버와 연결하지 못했어요. 오프라인으로 계속해요');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [resumed, showToast, tickMood, loadRecordQueue, connect, applyConnected]);

  /**
   * 오프라인이면 서버에 다시 닿았는지 본다(짧은 GET /health). 닿으면 서버의 프로필·일지로 바꾸고(데모 기록을 걷어 낸다)
   * 못 보낸 기록을 보낸다. 한 번에 하나
   */
  const reconnecting = useRef<Promise<boolean> | null>(null);
  const reconnect = useCallback((): Promise<boolean> => {
    if (!reconnecting.current) {
      reconnecting.current = (async () => {
        try {
          await request('/health', { auth: false, timeoutMs: PROBE_TIMEOUT_MS });
          applyConnected(await connect(), true);
          return true;
        } catch {
          return false;
        }
      })().finally(() => {
        reconnecting.current = null;
      });
    }
    return reconnecting.current;
  }, [connect, applyConnected]);

  // 오프라인인 동안 1분마다, 앱으로 돌아올 때 다시 본다. 결과 화면이 떠 있는 동안은(오프라인이면 이 기기에서 만든 결과)
  // 고를 때까지 기다린다
  const resultOpen = pendingAdventure !== null;
  useEffect(() => {
    if (mode !== 'offline' || resultOpen) return;
    const timer = setInterval(() => void reconnect(), RECONNECT_MS);
    const sub = RNAppState.addEventListener('change', (state) => {
      if (state === 'active') void reconnect();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [mode, resultOpen, reconnect]);

  // 온라인인데 보내다 끊겨 남은 기록이 있으면 앱으로 돌아올 때 다시 보낸다
  useEffect(() => {
    if (mode !== 'online' || !account) return;
    const sub = RNAppState.addEventListener('change', (state) => {
      if (state === 'active' && recordQueueRef.current.length > 0) void sendQueuedRecords(account).catch(() => undefined);
    });
    return () => sub.remove();
  }, [mode, account, sendQueuedRecords]);

  /** 갈아입은 테마를 서버에 보낸다. 닿지 못하면 pendingTheme에 남겨 다음에 다시 보낸다 */
  const sendTheme = useCallback(async (): Promise<'sent' | 'rejected' | 'unreached'> => {
    const themeId = pendingTheme.current;
    if (!themeId) return 'sent';
    try {
      await api.setTheme(themeId);
      if (pendingTheme.current === themeId) pendingTheme.current = null;
      return 'sent';
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 401) {
        if (pendingTheme.current === themeId) pendingTheme.current = null;
        return 'rejected';
      }
      return 'unreached';
    }
  }, []);

  /** 화면에서 광장 카드를 거두고 그 기록을 나만 보기로 */
  const dropCard = useCallback((adventureId: string) => {
    setAdventures((prev) => prev.map((a) => (a.id === adventureId ? { ...a, visibility: 'private' } : a)));
    setFeedPosts((prev) => prev.filter((p) => p.adventureId !== adventureId && p.id !== `post-${adventureId}`));
  }, []);

  /** 큐에 쌓인 테마·save/share를 순서대로 재시도 — 성공하면 제거, 실패하면 큐에 남긴다 */
  const flushRetryQueue = useCallback(async () => {
    await sendTheme();
    if (retryQueue.current.length === 0) return;
    const remaining: RetryJob[] = [];
    for (const job of retryQueue.current) {
      try {
        const save = () => api.saveAdventure(job.adventureId);
        if (job.action === 'save') await save();
        else if ((await shareOrKeep(() => api.shareAdventure(job.adventureId), save)) === 'kept') dropCard(job.adventureId);
        markSettled(job.adventureId);
      } catch (error) {
        // 서버가 받지 않는 것(지운 기록 404 등)은 다시 보내도 소용없다
        if (!isRejected(error)) remaining.push(job);
      }
    }
    retryQueue.current = remaining;
  }, [sendTheme, markSettled, dropCard]);

  const enqueueRetry = useCallback((adventureId: string, action: 'save' | 'share') => {
    const exists = retryQueue.current.some(
      (job) => job.adventureId === adventureId && job.action === action,
    );
    if (!exists) {
      retryQueue.current = [...retryQueue.current, { adventureId, action }];
    }
  }, []);

  const refreshFromServer = useCallback(async () => {
    try {
      const [me, advRes, feedRes, entryRes] = await Promise.all([
        api.me(),
        api.listAdventures(),
        loadFeed(),
        api.listEntries().catch(() => null),
      ]);
      setProfile(me.profile);
      setAdventures(advRes.adventures);
      setFeedPosts(feedRes.posts);
      if (entryRes) {
        setHeroRecords(entryRes.entries.map(entryToRecord));
        setHeroRecordsStatus('ready');
        tickMood();
      }
    } catch {
      // 새로고침 실패는 치명적이지 않다 — 화면의 낙관적 상태 유지
    }
    await flushRetryQueue();
  }, [flushRetryQueue, setProfile, tickMood]);

  // ── 서버가 뒤이어 채우는 능력치·판타지 번역 받기 ─────────────────
  /** 지금 받고 있는 모험 id — 같은 모험을 두 번 따라가지 않게 */
  const following = useRef(new Set<string>());

  /**
   * 결정기가 정한 기록 종류(능력치와 함께 온다)를 모습 계산의 기록에 붙인다. 원문 규칙과 달라 모습이 달라지면
   * 이 기록의 모습 바뀜(lastMoodChange)도 다시 센다 — "스쿼시 치러 갑니다"가 활기로 뛰지 않게 (docs/GAME_SYSTEM.md 23절)
   */
  const noteEntryKind = useCallback((next: AdventureResult) => {
    const kind = next.entryKind;
    if (!kind) return;
    const records = heroRecordsRef.current;
    const record = records.find((r) => r.id === next.entryId);
    if (!record || record.kind === kind) return;
    const updated = { ...record, kind };
    setHeroRecords((prev) => prev.map((r) => (r.id === updated.id ? { ...r, kind } : r)));
    setLastMoodChange((prev) => {
      if (prev?.adventureId !== next.id) return prev;
      const now = Date.now();
      const change = computeHeroMoodChange(
        { records: records.filter((r) => r.id !== updated.id), today: todayIso(), now },
        updated,
      );
      return { ...prev, to: change.to.mood };
    });
  }, []);

  /** 채워진 모험을 결과 화면(pending)과 일지(adventures)에 붙인다. 공개 범위는 이 기기에서 고른 것을 지킨다 */
  const applyLate = useCallback(
    (next: AdventureResult) => {
      setPendingAdventure((prev) => (prev?.id === next.id ? { ...next, visibility: prev.visibility } : prev));
      setAdventures((prev) =>
        prev.some((a) => a.id === next.id)
          ? prev.map((a) => (a.id === next.id ? { ...next, visibility: a.visibility } : a))
          : prev,
      );
      if (!next.pending?.includes('stats')) noteEntryKind(next);
      if (!next.pending?.includes('story') && freshOnStory.current.delete(next.id)) markFresh(next);
    },
    [markFresh, noteEntryKind],
  );

  /**
   * adventure.pending이 빌 때까지 GET /adventures/:id/wait를 다시 부른다 (서버가 끝나는 대로 돌려준다).
   * 세 번 내리 실패하면 지금 값(키워드 엔진 자리값)으로 끝낸다 — 화면이 "옮기는 중"에 멈춰 있지 않게.
   * 서버는 그 뒤에도 마저 채우므로, 다음 새로고침에서 번역이 보인다.
   */
  const followLate = useCallback(
    async (adventure: AdventureResult) => {
      if (!adventure.pending?.length || following.current.has(adventure.id)) return;
      following.current.add(adventure.id);
      let current = adventure;
      let failures = 0;
      try {
        while (current.pending?.length) {
          try {
            const { adventure: next } = await api.waitAdventure(current.id, current.pending);
            failures = 0;
            current = next;
            applyLate(next);
          } catch {
            failures += 1;
            if (failures >= 3) {
              applyLate({ ...current, pending: [] });
              return;
            }
            await new Promise((resolve) => setTimeout(resolve, 1000 * failures));
          }
        }
      } finally {
        following.current.delete(adventure.id);
      }
    },
    [applyLate],
  );

  // 세션 스냅숏으로 다시 올라왔으면, 채우던 모험을 이어서 받는다
  const resumedLate = useRef(false);
  useEffect(() => {
    if (resumedLate.current || !restored) return;
    resumedLate.current = true;
    const late = [restored.pendingAdventure, ...restored.adventures].filter(
      (a): a is AdventureResult => !!a?.pending?.length,
    );
    for (const a of late) void followLate(a);
  }, [restored, followLate]);

  // ── 로컬(오프라인) 생성 경로 — 공용 엔진 사용 ─────────────────
  const generateLocally = useCallback(
    (rawText: string, moodTagIds: string[], attachmentCount: number, firstRecord: boolean): AdventureResult => {
      const entry: DailyEntry = {
        // 서버도 이 id로 만든다 (다시 닿으면 대기열이 보낸다 — recordQueue.ts)
        id: newRecordId(),
        date: todayIso(),
        rawText,
        moodTags: moodTagIds,
        activityTags: [],
        attachments: Array.from({ length: attachmentCount }, (_, i) => ({
          id: `att-${i}`,
          kind: i === 1 ? 'video' : 'photo',
          label: '오늘의 순간',
        })),
        visibility: 'private',
        createdAt: new Date().toISOString(),
      };
      const theme = getThemeText(profile.themeId);
      // 서버와 같게 연속 기록 경험치 보너스 — 이 기기의 일지 기록 날짜로 센 연속 기록 (예시 기록은 세지 않는다)
      const streak = streakDays(
        visibleHeroRecords.filter((r) => !isStarterRecord(r) && r.date <= entry.date).map((r) => r.date),
        entry.date,
      );
      const generated = generateAdventureFromEntry(entry, { streakDays: streak }, theme);
      // 숙련도는 서버와 같은 사전·규칙으로 — 이 기기의 일지 기록 위에 쌓는다
      const skillGains = skillGainsFor({ rawText, tags: moodTagIds, date: entry.date }, visibleAdventures);
      const kind = lootKindOf(rawText, moodTagIds);
      const result = {
        ...generated,
        skillGains,
        ...(firstRecord && isUndoneKind(kind) ? { loot: withFirstRecordLoot(generated.loot, theme) } : {}),
      };
      // 서버와 같게: 이 기록까지 센 피로도가 높으면 회복 드랍이 조금 더 잘 나온다 (기록 id 주사위)
      const record: HeroRecord = {
        id: entry.id,
        date: entry.date,
        createdAt: entry.createdAt,
        rawText,
        tags: moodTagIds,
      };
      const now = Date.now();
      const fatigue = computeFatigue({ records: [...visibleHeroRecords, record], today: entry.date, now });
      const dropped = hasRecoveryDrop(fatigue, recoveryRoll(entry.id)) ? withRecoveryDrop(result, theme, record) : result;
      // 마지막에 한 번 굴려 칸을 변형으로 (빈손 막기·희귀도·★3 신호) — 서버와 같은 함수·같은 씨앗이다.
      // 켤 때부터 서버에 못 닿았으면(demo) 지난 기록을 모르므로 처음·오랜만·회복 신호 없이 굴린다. 다시 닿으면 서버가 정한 것으로 바뀐다
      const knowsPast = heroRecordsStatus !== 'demo';
      const past = visibleHeroRecords.filter((r) => !isStarterRecord(r) && !isDemoRecord(r));
      const notMine = new Set(visibleHeroRecords.filter((r) => !past.includes(r)).map((r) => r.id));
      return {
        ...dropped,
        loot: rollLoot(dropped.loot, {
          userId: account ?? profile.id,
          date: entry.date,
          minute: minuteNow(),
          kind,
          theme,
          history: visibleAdventures.filter((a) => !notMine.has(a.entryId)).map((a) => ({ date: a.date, loot: a.loot })),
          skillGains: knowsPast ? skillGains : [],
          recovered: knowsPast && recoversFromTired(past, record, now),
        }),
      };
    },
    [profile, account, heroRecordsStatus, visibleHeroRecords, visibleAdventures],
  );

  /** 새 기록을 모습 계산에 더하고, 모습이 어떻게 바뀌는지 남긴다 */
  const noteRecord = useCallback(
    (result: AdventureResult, rawText: string, moodTagIds: string[]) => {
      const record: HeroRecord = {
        id: result.entryId,
        date: result.date,
        createdAt: new Date().toISOString(),
        rawText,
        tags: moodTagIds,
        ...(result.entryKind ? { kind: result.entryKind } : {}),
      };
      // 바뀜 연출과 지금 모습이 같은 시각으로 잰 값이 되게 시각도 함께 넘긴다
      const now = Date.now();
      const change = computeHeroMoodChange(
        { records: visibleHeroRecords.filter((r) => r.id !== record.id), today: todayIso(), now },
        record,
      );
      setLastMoodChange({ adventureId: result.id, from: change.from.mood, to: change.to.mood });
      setMoodNow(now);
      setHeroRecords((prev) => [...prev.filter((r) => r.id !== record.id), record]);
    },
    [visibleHeroRecords],
  );

  const openServerResult = useCallback(
    (adventure: AdventureResult, rawText: string, tags: string[]) => {
      pendingSource.current = 'server';
      setPendingAdventure(adventure);
      void withUnsaved(async () => {
        const owner = await loadStoredAccount();
        if (!owner) return;
        setAccount(owner); // 연결을 마치기 전에 만든 첫 기록이어도 누구 것인지는 정해졌다
        await rememberUnsaved(AsyncStorage, owner, adventure.id);
      }).catch(() => undefined);
      noteRecord(adventure, rawText, tags);
      setMode('online');
      void flushRetryQueue(); // 서버가 다시 응답한다는 신호 — 밀린 저장/공유를 조용히 재시도
      void followLate(adventure); // 능력치·번역이 아직이면 끝나는 대로 받아 붙인다
    },
    [noteRecord, flushRetryQueue, followLate, withUnsaved],
  );

  const generateAdventure = useCallback(
    async (rawText: string, moodTagIds: string[], attachmentCount: number, options?: { firstRecord?: boolean; consent?: string | null }) => {
      const consent = options?.consent ?? null;
      const generateOnServer = async () => {
        await ensureSession(); // connecting 중이어도 세션을 보장 (single-flight라 중복 계정 없음)
        const res = await api.generateAdventure({
          rawText,
          moodTags: moodTagIds,
          date: todayIso(),
          localMin: minuteNow(),
          consent,
        });
        openServerResult(res.adventure, rawText, moodTagIds);
        return res.adventure;
      };

      // connecting(부트스트랩 중)도 서버 우선 — 성공하면 그대로 online 승격. 오프라인이면 다시 닿았는지 먼저 짧게 본다
      if (mode !== 'offline' || (await reconnect())) {
        try {
          return await generateOnServer();
        } catch (error) {
          // 같은 계정으로 다시 받는 것(토큰 갱신)도 서버가 거절했다(서버 재시드 등) → ensureSession이 새 익명 세션을 만들고 1회 재시도
          if (error instanceof ApiError && error.status === 401) {
            try {
              return await generateOnServer();
            } catch {
              // 재시도도 실패 → 아래 오프라인 폴백
            }
          } else if (error instanceof ApiError && error.status < 500) {
            throw error; // 검증 오류 등 — 사용자에게 그대로 전달
          }
          setMode('offline');
          showToast('서버가 잠시 자리를 비웠어요. 오프라인으로 기록했어요');
        }
      }
      const result = generateLocally(rawText, moodTagIds, attachmentCount, options?.firstRecord ?? false);
      pendingSource.current = 'local';
      setPendingAdventure(result);
      noteRecord(result, rawText, moodTagIds);
      // 결과가 나오는 순간 기기에 나만 보기로 쌓는다 — 고르기 전에 앱이 꺼져도 남게 (공유를 고르면 공유로 올린다)
      const job: RecordJob = {
        entryId: result.entryId,
        rawText,
        moodTags: moodTagIds,
        date: result.date,
        createdAt: new Date().toISOString(),
        action: 'save',
        ...(consent ? { consent } : {}),
        adventure: result,
      };
      pendingLocalJob.current = job;
      void enqueueRecord(job);
      return result;
    },
    [mode, reconnect, generateLocally, showToast, noteRecord, openServerResult, enqueueRecord],
  );

  const refresh = useCallback(async () => {
    if (mode === 'offline') return;
    await refreshFromServer();
  }, [mode, refreshFromServer]);

  const findAdventure = useCallback(
    (id: string) => {
      if (pendingAdventure?.id === id) return pendingAdventure;
      return visibleAdventures.find((a) => a.id === id);
    },
    [pendingAdventure, visibleAdventures],
  );

  /** 오프라인 전용 — 보상을 로컬 프로필에 합산 */
  const applyRewardsLocally = useCallback((result: AdventureResult) => {
    setProfile((prev) => {
      const inventory = [...prev.inventory];
      for (const item of result.loot) {
        const existing = inventory.findIndex((i) => i.id === item.id);
        if (existing >= 0) {
          inventory[existing] = {
            ...inventory[existing],
            quantity: inventory[existing].quantity + item.quantity,
          };
        } else {
          inventory.push(item);
        }
      }
      const key = titleKeyOf(result);
      const titleKeys = !key || prev.titleKeys.includes(key) ? prev.titleKeys : [key, ...prev.titleKeys];
      const theme = getThemeText(prev.themeId);
      return {
        ...prev,
        xp: prev.xp + result.xpGained,
        stardust: prev.stardust + result.currencyGained,
        inventory,
        titleKeys,
        titles: titleKeys.map((k) => titleText(k, theme)),
      };
    });
  }, [setProfile]);

  const savePrivate = useCallback(
    (id: string) => {
      const result = pendingAdventure?.id === id ? pendingAdventure : null;
      if (!result) return;
      // 낙관적 로컬 반영 → 화면은 즉시 이동
      setAdventures((prev) => [{ ...result, visibility: 'private' }, ...prev]);
      setPendingAdventure(null);
      markFreshWhenStory(result);

      if (pendingSource.current === 'server') {
        showToast('일지에 나만 보기로 저장했어요');
        api
          .saveAdventure(id)
          .then((res) => {
            markSettled(id);
            if (res.profileDelta?.leveledUp) {
              showToast(`레벨이 올랐어요. 이제 Lv ${res.profileDelta.level}이에요`);
            }
            return refreshFromServer();
          })
          .catch(() => {
            enqueueRetry(id, 'save');
            showToast('저장이 서버에 닿지 못했어요. 연결되면 다시 보낼게요');
          });
      } else {
        // 대기열에는 결과가 나올 때 이미 나만 보기로 쌓였다 — 서버에 다시 닿으면 보낸다
        applyRewardsLocally(result);
        showToast('이 기기에 나만 보기로 저장했어요. 연결되면 일지에 보낼게요');
      }
    },
    [pendingAdventure, applyRewardsLocally, refreshFromServer, showToast, enqueueRetry, markFreshWhenStory, markSettled],
  );

  // 결과 화면에서 고르지 않고 떠나는 길에 Provider가 다시 올라왔으면(위 세션 스냅숏), 결과 화면의
  // beforeRemove 저장이 불리지 않는다. 지금 그 결과 화면이 아니면 기본값대로 나만 보기로 저장한다.
  const restoredPendingId = restored?.pendingAdventure?.id;
  // 다시 세워진 화면들이 자리 잡은 뒤에 본다.
  const leaveSaved = useRef(false);
  useEffect(() => {
    if (!restoredPendingId || leaveSaved.current || Platform.OS !== 'web') return;
    const timer = setTimeout(() => {
      leaveSaved.current = true;
      if (!window.location.pathname.includes(restoredPendingId)) savePrivate(restoredPendingId);
    }, 0);
    return () => clearTimeout(timer);
  }, [restoredPendingId, savePrivate]);

  const shareToPlaza = useCallback(
    (id: string) => {
      const result =
        pendingAdventure?.id === id ? pendingAdventure : visibleAdventures.find((a) => a.id === id);
      if (!result) return;
      const safe = sanitizeForSharing(result);
      // 이 기기에서 쓰고 아직 서버에 없는 기록 — 공유로 올려 두고 다시 닿으면 서버가 올린다
      const queued = recordQueueRef.current.find((p) => p.job.adventure.id === id)?.job;
      const local = (pendingAdventure?.id === id && pendingSource.current === 'local') || !!queued;

      // 낙관적 로컬 포스트 — 서버 응답이 오면 실제 포스트로 교체된다
      const optimisticPost: FeedPost = {
        id: `post-${safe.id}`,
        themeId: safe.themeId,
        author: { name: profile.name, avatar: profile.avatar, colorRole: 'will' },
        timeAgo: '방금 전',
        adventureTitle: safe.title,
        summary: safe.narrative.slice(0, 3),
        statTags: safe.statDeltas
          .filter((d) => d.tone !== 'effort')
          .slice(0, 2)
          .map((d) => ({ key: d.key, delta: d.delta, label: `${d.label} +${d.delta}`, colorRole: 'will' as const })),
        lootTags: safe.loot
          .flatMap((l) => (isLootId(l.id) ? [{ slot: l.id, label: l.name, icon: l.icon }] : []))
          .slice(0, 1),
        reactions: [
          { type: 'blessing', label: '축복', count: 0 },
          { type: 'potion', label: '포션', count: 0 },
          { type: 'cheer', label: '응원', count: 1 },
        ],
        commentsCount: 0,
        imageVariant: safe.heroTheme,
        isMine: true,
        adventureId: safe.id,
      };
      // 번역이 아직이면 제목·서사가 키워드 엔진 자리값이다 — 서버가 번역을 기다려 만든 카드를 받을 때까지 비워 둔다.
      // 서버에 아직 없는 기록은 올라가지 않았으니 광장에 미리 놓지 않는다
      if (!result.pending?.includes('story') && !local) {
        setFeedPosts((prev) => [optimisticPost, ...prev.filter((p) => p.id !== optimisticPost.id)]);
      }
      if (pendingAdventure?.id === id) {
        setAdventures((prev) => [{ ...safe }, ...prev]);
        setPendingAdventure(null);
        markFreshWhenStory(result);
      } else {
        setAdventures((prev) =>
          prev.map((a) => (a.id === id ? { ...a, visibility: 'shared' } : a)),
        );
      }
      if (local) {
        const job = queued ?? (pendingLocalJob.current?.adventure.id === id ? pendingLocalJob.current : null);
        if (job) void enqueueRecord({ ...job, action: 'share' as RecordAction });
        if (pendingAdventure?.id === id) applyRewardsLocally(result);
        showToast('연결되면 광장에 판타지 요약만 올릴게요. 쓴 문장은 나만 봐요');
        return;
      }
      showToast('광장에 판타지 요약만 올렸어요. 쓴 문장은 나만 봐요');

      if (pendingSource.current === 'server' || mode === 'online') {
        api
          .shareAdventure(id)
          .then((res) => {
            markSettled(id);
            // 낙관적 포스트 → 서버의 실제 포스트로 교체 (id가 달라 리액션이 유실되지 않도록)
            if (res.post) {
              const serverPost = { ...res.post, isMine: true };
              setFeedPosts((prev) => [
                serverPost,
                ...prev.filter((p) => p.id !== optimisticPost.id && p.id !== serverPost.id),
              ]);
            }
            return refreshFromServer();
          })
          .catch(async (error: unknown) => {
            if (!isAgeDenied(error)) {
              enqueueRetry(id, 'share');
              showToast('광장에 올리지 못했어요. 연결되면 다시 보낼게요');
              return;
            }
            // 나이로 막혔다 — 미리 놓은 카드를 거두고 나만 보기로 남긴다
            dropCard(id);
            showToast('광장에는 올리지 않고 나만 보기로 남겼어요');
            try {
              await api.saveAdventure(id);
              markSettled(id);
            } catch {
              enqueueRetry(id, 'save');
            }
            await refreshFromServer();
          });
      } else {
        applyRewardsLocally(result);
      }
    },
    [
      pendingAdventure,
      visibleAdventures,
      profile,
      mode,
      enqueueRecord,
      applyRewardsLocally,
      refreshFromServer,
      showToast,
      enqueueRetry,
      markFreshWhenStory,
      markSettled,
      dropCard,
    ],
  );

  const unshareRecord = useCallback(
    async (adventureId: string): Promise<boolean> => {
      const queued = recordQueueRef.current.find((p) => p.job.adventure.id === adventureId);
      if (queued) {
        // 아직 이 기기에만 있는 기록 — 올리기로 쌓인 것을 나만 보기로 바꾼다 (서버에는 카드가 없다)
        setRecordQueue((prev) =>
          prev.map((p) => (p.job.adventure.id === adventureId ? { ...p, job: { ...p.job, action: 'save' } } : p)),
        );
      } else {
        try {
          await api.unshareAdventure(adventureId);
        } catch (error) {
          showToast(userMessage(error, '광장에서 내리지 못했어요. 잠시 뒤 다시 해 주세요.'));
          return false;
        }
      }
      retryQueue.current = retryQueue.current.filter((j) => !(j.adventureId === adventureId && j.action === 'share'));
      dropCard(adventureId);
      showToast('광장에서 내렸어요. 일지에는 나만 보기로 남아요');
      if (!queued) void refreshFromServer();
      return true;
    },
    [setRecordQueue, showToast, refreshFromServer, dropCard],
  );

  const deleteRecord = useCallback(
    async (entryId: string): Promise<boolean> => {
      try {
        await api.deleteEntry(entryId);
      } catch (error) {
        showToast(userMessage(error, '기록을 지우지 못했어요. 잠시 뒤 다시 해 주세요.'));
        return false;
      }
      // 서버가 지웠다 — 이 기기에 남은 흔적(일지·모습·광장 카드·대기열·재시도)도 뺀 뒤 서버 값으로 맞춘다
      const gone = new Set(visibleAdventures.filter((a) => a.entryId === entryId).map((a) => a.id));
      setAdventures((prev) => prev.filter((a) => a.entryId !== entryId));
      setHeroRecords((prev) => prev.filter((r) => r.id !== entryId));
      setFeedPosts((prev) => prev.filter((p) => !(p.adventureId && gone.has(p.adventureId)) && !gone.has(p.id.replace(/^post-/, ''))));
      setRecordQueue((prev) => withoutRecordJob(prev, entryId));
      retryQueue.current = retryQueue.current.filter((j) => !gone.has(j.adventureId));
      tickMood();
      showToast('기록을 지웠어요');
      void refreshFromServer();
      return true;
    },
    [visibleAdventures, setRecordQueue, showToast, tickMood, refreshFromServer],
  );

  /** 서버의 캐릭터 요약(프로필 + 최근 해금)을 새로고침 — 오프라인이면 안전한 no-op */
  const refreshCharacter = useCallback(async () => {
    if (mode !== 'online') return;
    try {
      const res = await api.character();
      setProfile(res.profile);
      setRecentUnlocks(res.recentUnlocks);
    } catch {
      // 실패해도 치명적이지 않다 — 화면은 기존 상태를 유지
    }
  }, [mode, setProfile]);

  const changeTheme = useCallback(
    async (themeId: ThemeId) => {
      // 가진 테마인지는 옷장(useWardrobeGate)과 서버가 본다 — 튜토리얼을 막 마친 때는 프로필의 권리 표가 아직 옛 값이다
      const previous = profile.themeId;
      pendingTheme.current = themeId;
      setProfile((prev) => ({ ...prev, themeId }));
      if (mode === 'offline') return true; // 이 세션은 서버 없이 — 기기에서만 바꾼다
      const sent = await sendTheme();
      if (sent === 'rejected') {
        setProfile((prev) => (prev.themeId === themeId ? { ...prev, themeId: previous } : prev));
        showToast('아직 열리지 않은 옷이에요');
        return false;
      }
      if (sent === 'sent') void refreshCharacter(); // 직업·칭호 이름을 서버 값으로
      return true;
    },
    [profile.themeId, mode, sendTheme, setProfile, showToast, refreshCharacter],
  );

  const chooseAge = useCallback(
    async (band: AgeBand) => {
      const chosen = await api.setAge(band).catch((error: unknown) => {
        if (isAgeUnasked(error)) return null;
        throw error;
      });
      if (!chosen) return refreshCharacter();
      await saveAge(AsyncStorage, profile.id, chosen.ageBand);
      setProfile((prev) => ({ ...prev, ...chosen }));
    },
    [profile.id, setProfile, refreshCharacter],
  );

  // 켜 둔 앱에서 바뀐 약관이 시행되면(또는 미뤄지면) 프로필을 다시 받는다 — 서버가 그때부터 나이 구간 칸을 싣는다
  const { inForce } = useNewTerms();
  const wasInForce = useRef(inForce);
  useEffect(() => {
    if (wasInForce.current === inForce) return;
    wasInForce.current = inForce;
    void refreshCharacter();
  }, [inForce, refreshCharacter]);

  const changeNickname = useCallback(
    async (nickname: string, shown = profile.nicknameState?.pick ? profile.name : undefined): Promise<string | null> => {
      if (mode !== 'online') return NICKNAME_COPY.offline;
      const show = ({ name, nicknameState }: UserProfile) => {
        setProfile((prev) => ({ ...prev, name, nicknameState }));
        setFeedPosts((prev) => prev.map((p) => (p.isMine ? { ...p, author: { ...p.author, name } } : p)));
      };
      try {
        show(await api.setNickname(nickname, shown));
        return null;
      } catch (error) {
        // 답만 끊겼거나 다른 기기에서 먼저 골랐을 수 있다 — 서버에 이 닉네임으로 되어 있으면 된 것이다
        const current = await api.currentNickname().catch(() => null);
        if (current) show(current);
        if (current?.name === nickname && !current.nicknameState?.pick) return null;
        return userMessage(error, NICKNAME_COPY.failed);
      }
    },
    [mode, profile.name, profile.nicknameState, setProfile],
  );

  /** 서버 인벤토리를 새로고침해 profile.inventory에 반영 — 오프라인이면 안전한 no-op */
  const refreshInventory = useCallback(async () => {
    if (mode !== 'online') return;
    try {
      const res = await api.inventory();
      setProfile((prev) => ({
        ...prev,
        inventory: res.items,
        titles: res.titles,
        titleKeys: res.titleKeys,
        stardust: res.currency.stardust,
        memoryStones: res.currency.memoryStones,
      }));
    } catch {
      // 실패해도 치명적이지 않다 — 화면은 기존 상태를 유지
    }
  }, [mode, setProfile]);

  // 이번 주·오늘 숫자가 날짜를 따라가게 모습 시계(30분마다, 앱으로 돌아올 때)에 맞춰 다시 센다
  const skills = useMemo(() => skillBook(visibleAdventures, todayIso()), [visibleAdventures, moodNow]); // eslint-disable-line react-hooks/exhaustive-deps

  const fatigue =
    heroRecordsStatus === 'ready' || heroRecordsStatus === 'demo'
      ? heroMood.facts.fatigue
      : mode === 'online'
        ? profile.fatigue
        : null;

  // 렌더할 때마다 세션 스냅숏을 고친다 (위 SessionSnapshot)
  useEffect(() => {
    session = {
      mode,
      profile,
      adventures,
      feedPosts,
      pendingAdventure,
      heroRecords,
      heroRecordsStatus,
      lastMoodChange,
      freshLootIds,
      pendingSource: pendingSource.current,
      retryQueue: retryQueue.current,
      pendingTheme: pendingTheme.current,
      recordQueue,
      account,
    };
  });

  const value = useMemo<AppState>(
    () => ({
      mode,
      reconnect,
      account,
      profile,
      adventures: visibleAdventures,
      feedPosts,
      pendingAdventure,
      recentUnlocks,
      toast,
      heroRecords: visibleHeroRecords,
      heroRecordsStatus,
      heroMood,
      moodNow,
      fatigue,
      skills,
      lastMoodChange,
      freshLootIds,
      clearFreshLoot,
      generateAdventure,
      openServerResult,
      refresh,
      findAdventure,
      savePrivate,
      shareToPlaza,
      unshareRecord,
      deleteRecord,
      refreshCharacter,
      refreshInventory,
      changeTheme,
      chooseAge,
      changeNickname,
      showToast,
      dismissToast,
    }),
    [
      mode,
      reconnect,
      account,
      profile,
      visibleAdventures,
      feedPosts,
      pendingAdventure,
      recentUnlocks,
      toast,
      visibleHeroRecords,
      heroRecordsStatus,
      heroMood,
      moodNow,
      fatigue,
      skills,
      lastMoodChange,
      freshLootIds,
      clearFreshLoot,
      generateAdventure,
      openServerResult,
      refresh,
      findAdventure,
      savePrivate,
      shareToPlaza,
      unshareRecord,
      deleteRecord,
      refreshCharacter,
      refreshInventory,
      changeTheme,
      chooseAge,
      changeNickname,
      showToast,
      dismissToast,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppState {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
