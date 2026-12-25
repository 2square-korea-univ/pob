import type { AdventureResult, HeroRecord } from '../../packages/shared/src';

/**
 * 서버에 닿지 못할 때 이 기기에서 쓴 기록 — 기기(RECORD_QUEUE_KEY)에 쌓았다가 다시 닿으면 보낸다 (AppState).
 * 예전에는 메모리에만 있어서 앱을 다시 켜면 사라졌고, 서버가 돌아와도 보내지 않았다.
 *
 * - 결과가 나오는 순간 "나만 보기"로 쌓는다 — 결과 화면에서 고르지 않고 앱이 꺼져도 남게(고르지 않고 떠나면 나만 보기,
 *   결과 화면 규칙과 같다). 공유를 고르면 공유로 올린다.
 * - 다시 닿으면 앱이 정한 같은 id로 서버가 기록을 새로 만들고(POST /adventures/generate의 id — 다시 보내도 하나)
 *   고른 대로 저장·공유한다. 이야기와 보상은 서버가 다시 정한다.
 * - 계획·튜토리얼 대기열과 같게 그때의 계정을 적고 그 계정으로만 보낸다. 계정이 생기기 전(처음부터 서버에 닿지 못함)에
 *   쓴 것은 처음 닿는 계정이 받는다.
 * - 보내기 전까지 일지·모습은 서버 목록에 이 대기열을 얹어 보여 준다 — 앱을 다시 켜도 쓴 기록이 보이게.
 *
 * 서버가 만든 기록의 저장 전 목록은 따로 있다(unsavedResults). React Native에 기대지 않는 순수 함수만 둔다.
 */

export const RECORD_QUEUE_KEY = 'haru.record.outbox';

export type RecordAction = 'save' | 'share';

export interface RecordJob {
  /** 앱이 정한 기록 id (uuid) — 서버도 이 id로 만든다 */
  entryId: string;
  rawText: string;
  moodTags: string[];
  date: string;
  createdAt: string;
  action: RecordAction;
  /** 외부 AI로 보내기를 거절하고 쓴 글 — 그 뒤에 동의했어도 이 글은 보내지 않는다 (POST /adventures/generate의 stayHome) */
  stayHome?: true;
  /** 이 기기에서 만든 결과 — 보내기 전까지 일지에 보인다 */
  adventure: AdventureResult;
}

export interface PendingRecordJob {
  account: string | null;
  job: RecordJob;
}

/** 대기열에 더한다. 같은 기록이 이미 있으면 바꾼다 — 나만 보기로 쌓인 것을 공유로 올리는 때. 공유를 나만 보기로 내리지는 않는다 */
export function queueRecordJob(
  queue: readonly PendingRecordJob[],
  account: string | null,
  job: RecordJob,
): PendingRecordJob[] {
  const at = queue.findIndex((p) => p.job.entryId === job.entryId);
  if (at < 0) return [...queue, { account, job }];
  const prev = queue[at];
  const action: RecordAction = prev.job.action === 'share' ? 'share' : job.action;
  return queue.map((p, i) => (i === at ? { account: prev.account ?? account, job: { ...job, action } } : p));
}

/** 이 계정으로 보낼(이 계정 화면에 얹을) 것 — 그 계정이 쓴 것과 계정이 생기기 전에 쓴 것. 차례는 그대로 */
export function pendingRecordJobsFor(queue: readonly PendingRecordJob[], account: string | null): PendingRecordJob[] {
  return queue.filter((p) => p.account === null || p.account === account);
}

/** 보낸(또는 서버가 받지 않는) 기록 하나를 뺀다 */
export function withoutRecordJob(queue: readonly PendingRecordJob[], entryId: string): PendingRecordJob[] {
  return queue.filter((p) => p.job.entryId !== entryId);
}

/**
 * 일지 목록에 아직 못 보낸 기록을 얹는다 (최근 것이 위). 목록에 이미 있으면(같은 결과, 또는 같은 기록으로 서버가
 * 만든 결과) 얹지 않는다. 공개 범위는 고른 대로 보인다.
 */
export function withQueuedAdventures(list: readonly AdventureResult[], jobs: readonly RecordJob[]): AdventureResult[] {
  const ids = new Set(list.map((a) => a.id));
  const entries = new Set(list.map((a) => a.entryId));
  const queued = jobs
    .filter((job) => !ids.has(job.adventure.id) && !entries.has(job.entryId))
    .map((job) => ({ ...job.adventure, visibility: job.action === 'share' ? ('shared' as const) : ('private' as const) }));
  return queued.length ? [...queued.reverse(), ...list] : [...list];
}

/** 모습 계산에 못 보낸 기록을 얹는다 */
export function withQueuedRecords(records: readonly HeroRecord[], jobs: readonly RecordJob[]): HeroRecord[] {
  const ids = new Set(records.map((r) => r.id));
  const extra = jobs
    .filter((job) => !ids.has(job.entryId))
    .map((job) => ({ id: job.entryId, date: job.date, createdAt: job.createdAt, rawText: job.rawText, tags: job.moodTags }));
  return extra.length ? [...records, ...extra] : [...records];
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isAction = (v: unknown): v is RecordAction => v === 'save' || v === 'share';
const isAdventure = (v: unknown): v is AdventureResult =>
  !!v && typeof v === 'object' && isText((v as AdventureResult).id) && isText((v as AdventureResult).date);

function parseJob(value: unknown): RecordJob | null {
  if (!value || typeof value !== 'object') return null;
  const job = value as Partial<RecordJob>;
  if (!isAction(job.action) || !isAdventure(job.adventure)) return null;
  if (!isText(job.entryId) || !isText(job.rawText) || !isText(job.date) || !isText(job.createdAt)) return null;
  return {
    entryId: job.entryId,
    rawText: job.rawText,
    moodTags: Array.isArray(job.moodTags) ? job.moodTags.filter(isText) : [],
    date: job.date,
    createdAt: job.createdAt,
    action: job.action,
    ...(job.stayHome === true ? { stayHome: true as const } : {}),
    adventure: job.adventure,
  };
}

/** 기기에 적힌 대기열을 읽는다 — 모양이 틀린 것은 버린다 */
export function parsePendingRecordJobs(raw: string | null): PendingRecordJob[] {
  let value: unknown;
  try {
    value = raw ? JSON.parse(raw) : null;
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const owned = item as { account?: unknown; job?: unknown } | null;
    const job = owned && typeof owned === 'object' ? parseJob(owned.job) : null;
    return job ? [{ account: isText(owned!.account) ? owned!.account : null, job }] : [];
  });
}

/** 앱이 정하는 기록 id — 서버가 uuid로 받는다 */
export function newRecordId(random: () => number = Math.random): string {
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(random() * 4)]}${hex(3)}-${hex(12)}`;
}
