import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

import {
  doneTextOf,
  type EntryKind,
  entryKindByRules,
  extractActivities,
  isUndoneKind,
} from '../../../../packages/shared/src/index.js';
import { conceptsOf, expandSlang, plainWordsOf, relatedConcepts } from './concepts.js';
import type { LibraryEntry } from './types.js';

/**
 * 번역 묶음에서 사용자 기록에 맞는 번역을 고른다.
 *
 * 0. 중심 활동 (concepts.ts): 기록의 줄임말을 풀고("오운완" → 운동했다) 활동들을 찾아, 표 순서가 앞선 것을 중심 활동으로 본다 —
 *    몸을 쓴 일이 '퇴근' 같은 배경보다, 그날의 일이 '뿌듯' 같은 기분보다 앞선다. 중심 활동이 있으면 그 활동(또는 그 넓은 활동)이
 *    있는 씨앗만 고르고, 씨앗의 중심 활동도 기록에 있어야 한다. 그런 씨앗이 없으면 mock이다 — 달리기 기록에 '퇴근' 이야기를 주지 않게.
 *    점수는 중심 활동 일치 → 기록의 활동을 얼마나 덮는지 → 기록에 없는 활동이 씨앗에 있으면 감점 → 낱말 담김 순이고,
 *    길이 보정으로 기록 쪽에서 본 담김(기록 낱말 중 씨앗에 있는 비율)에 무게를 둔다 — 한 낱말짜리 씨앗이 긴 기록을 이기지 않게.
 *    낱말 담김은 활동의 흔한 표현을 덧붙인 글로 잰다 ("5km 뛰었다"는 "러닝함"을 통째로 담는다).
 *    활동을 하나도 못 찾은 기록은 아래 1의 낱말 맞추기만 쓴다.
 * 1. 가장 가까운 씨앗: 씨앗 원문이 사용자 기록에 얼마나 들어 있는지(담김)가 기준이다 — 씨앗의 낱말마다 사용자 기록에 있는지
 *    보고(두 글자씩 쪼갠 조각의 절반 이상, 한 글자 낱말은 낱말째) 낱말 길이로 무게를 단 비율. '오늘·그냥·너무' 같은 군말은 뺀다.
 *    씨앗을 만든 모델이 고른 핵심 낱말(군말 빼고)이 하나는 있어야 하고, 키워드 엔진 활동이 둘 다 잡혔는데 하나도 겹치지 않으면
 *    다른 일이라 보고 뺀다. 기록이 길면(낱말 LONG_RECORD_WORDS개 이상) 기록 낱말의 LONG_MIN_IN_SEED는 씨앗에 있어야 한다.
 * 2. 그 씨앗의 변주 중 이 사용자가 최근에 받지 않은 것(제목으로 가린다). 다 받았으면 비슷하게 가까운 씨앗,
 *    그것도 없으면 가장 오래전에 받은 변주.
 *    짧은 기록("낮잠 잤다")은 씨앗보다 짧아서 담김이 낮다 — 기록이 통째로 씨앗 안에 있고 씨앗도 SHORT_MIN_CONTAINMENT만큼
 *    기록 안에 있으면 brief로 쓴다.
 * 3. 어색함 피하기: 씨앗이 거의 다 담겨 있고(FULL_CONTAINMENT) 씨앗의 숫자가 사용자 기록에도 있으면 번역을 통째로 쓴다(full).
 *    아니면(brief) 씨앗에만 있는 내용·숫자가 옮겨지지 않게 제목과 수량 표현 없는 서사 한 문장만 쓰고,
 *    현실을 비추는 부제는 키워드 엔진 것을 쓴다. 담김이 MIN_CONTAINMENT보다 낮으면 고르지 않고 mock으로 넘긴다 —
 *    "버스 놓침"을 "버스 타려고 뛰었다"에 주면 결과가 뒤집히니, 덜 맞는 것을 주느니 mock이 낫다.
 */

export type LibraryMode = 'full' | 'brief';

export interface LibraryQuery {
  rawText: string;
  tags?: string[];
  /** 이 사용자가 최근에 받은 이야기 제목. 최신 것이 앞 */
  recentTitles?: string[];
  /** 기록 종류 (결정기가 정했거나 원문 규칙). 없으면 원문 규칙 */
  kind?: EntryKind;
}

export interface LibraryPick {
  entry: LibraryEntry;
  mode: LibraryMode;
  /** brief면 쓸 서사 (수량 표현 없는 한 문장), full이면 entry.narrative */
  narrative: string[];
  score: number;
}

/** 씨앗이 사용자 기록에 이만큼 담겨 있어야 고른다 (brief) */
export const MIN_CONTAINMENT = 0.6;
/** 이만큼 담겨 있고 숫자가 맞으면 번역을 통째로 쓴다 (full) */
export const FULL_CONTAINMENT = 0.8;
/** 사용자 기록이 통째로 씨앗 안에 있을 때(짧은 기록), 씨앗이 기록에 이만큼은 담겨 있어야 brief로 쓴다 */
export const SHORT_MIN_CONTAINMENT = 0.5;
/** 가장 가까운 씨앗 점수의 이 비율 안이면 "비슷하게 가까운" 씨앗이다 */
const NEAR_TIER = 0.9;
/** 활동을 못 찾은 기록이 이만큼 길면 짧은 씨앗 하나로 고르지 않는다 */
const LONG_RECORD_WORDS = 5;
const LONG_MIN_IN_SEED = 0.2;

/** 씨앗을 쪼갤 때 빼는 군말 — 어느 기록에나 들어가서 같은 일인지 가르지 못한다 */
const FILLERS = new Set([
  '오늘', '오늘도', '오늘은', '하루', '하루종일', '좀', '그냥', '너무', '진짜', '정말', '완전', '엄청', '다', '또', '잘', '막',
  '결국', '그래도', '아직', '조금', '괜히', '계속', '그래서', '근데', '이제', '드디어', '역시', '왠지', '살짝', '거의', '한번',
]);

interface SeedGroup {
  seedId: string;
  seed: string;
  keywords: string[];
  /** 씨앗의 낱말 (군말 뺀 것) */
  words: string[];
  activities: Set<string>;
  /** 씨앗의 활동 (중심성 순서) */
  concepts: string[];
  numbers: Set<number>;
  grams: Set<string>;
  /** 씨앗의 기록 종류 (원문 규칙) — 한 일이 없는 씨앗("짐 싸기 귀찮다")은 같은 종류 기록에만 준다 (kindFits) */
  kind: EntryKind;
  entries: LibraryEntry[];
}

const NATIVE_NUMBERS: Record<string, number> = {
  한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스무: 20,
};
const COUNTERS = '번|잔|개|시간|그릇|공기|바퀴|권|장|판|명|곡|쪽|층|군데|병|알|살|달|주|분|정거장';

/**
 * 씨앗 종류가 기록 종류에 맞는가 — 한 일이 없는 기록은 같은 종류 씨앗만(가는 중에 머뭇거린 이야기가 붙지 않게),
 * 한 일이 있는 기록(섞임 포함)은 한 일이 있는 씨앗만
 */
function kindFits(seedKind: EntryKind, kind: EntryKind): boolean {
  return isUndoneKind(kind) ? seedKind === kind : !isUndoneKind(seedKind);
}

/** 기록 속 숫자 (아라비아 숫자와 "세 잔"처럼 단위가 붙은 고유어 수) */
export function numbersIn(text: string): Set<number> {
  const found = new Set<number>();
  for (const m of text.matchAll(/\d+(?:\.\d+)?/g)) found.add(Number(m[0]));
  const native = new RegExp(`(?:^|[^가-힣])(${Object.keys(NATIVE_NUMBERS).join('|')}) ?(?:${COUNTERS})`, 'g');
  for (const m of text.matchAll(native)) found.add(NATIVE_NUMBERS[m[1]]);
  return found;
}

/**
 * 판타지 문장에 수량 표현이 있는지 — brief에서 씨앗의 숫자가 옮겨진 문장을 빼려고 거칠게 본다.
 * 틀려도 문장 하나를 덜 쓸 뿐이라 넓게 잡는다.
 */
export function hasCountWord(sentence: string): boolean {
  return (
    /\d/.test(sentence) ||
    /(?:^|[^가-힣])(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|스무|스물|서른|마흔|쉰|백|천)(?: ?(?:번|잔|개|시간|그릇|바퀴|권|장|판|명|곡|쪽|층|걸음|리그|톨|닢|모금|조각|줄|마디|송이|방울|켤레|척|채|병|통|알|눈금|뼘|날|밤|해|달|주|분|번째|겹|가지))/.test(
      sentence,
    ) ||
    // 둘 이상의 수 + 띄어 쓴 낱말은 단위가 무엇이든 수량으로 본다 ("세 굽이", "스무 모래눈금", "두 자루").
    // "한"은 "한낮·한참"처럼 수가 아닌 때가 많아 위 단위 목록으로만 본다
    /(?:^|[^가-힣])(?:두|세|네|다섯|여섯|일곱|여덟|아홉|열|스무|스물|서른|마흔|쉰) [가-힣]/.test(sentence) ||
    /이틀|사흘|나흘|닷새|엿새|이레|여드레|아흐레|열흘|보름|번째|\S째/.test(sentence)
  );
}

const normalize = (s: string) => s.replace(/[\s.,!?~…ㅋㅎㅠㅜ'"“”‘’()[\]]/g, '');

/**
 * 낱말들 (한글·영문, 숫자는 숫자 검사가 따로 본다). 군말과 ㅋㅋ·ㅠㅠ는 빼고, 세 글자 이상이면 끝 어미 한 글자
 * (다·요·음·함·임)를 뗀다 — "뛰었다"와 "뛰었음"을 같은 낱말로 보게
 */
function wordsOf(text: string): string[] {
  return (text.match(/[가-힣A-Za-z]+/g) ?? [])
    .filter((w) => !FILLERS.has(w))
    .map((w) => (w.length >= 3 && /[다요음함임]$/.test(w) ? w.slice(0, -1) : w));
}

/** 한 글자 낱말이 기록에 낱말로 있는지 ("비 맞음"의 비는 "비가·비를"에는 있고 "비몽사몽"에는 없다) */
function singleIn(text: string, ch: string): boolean {
  return new RegExp(`(?:^|[^가-힣])${ch}(?:[이가을를은는도에와랑의]|(?=[^가-힣]|$))`).test(text);
}

/** 씨앗 낱말이 기록에 있는지: 두 글자씩 쪼갠 조각의 과반 (활용이 달라도 — "떨었음" ↔ "떨었어요") */
function wordIn(text: string, word: string): boolean {
  if (word.length === 1) return singleIn(text, word);
  const pairs = Array.from({ length: word.length - 1 }, (_, i) => word.slice(i, i + 2));
  // 조각이 둘 이상이면 과반 — "운동화"가 "운동했다"에 있다고 보지 않게
  const matched = pairs.filter((p) => keywordIn(text, p)).length;
  return pairs.length === 1 ? matched === 1 : matched * 2 > pairs.length;
}

/** 씨앗 낱말 중 사용자 기록에 있는 것의 비율 (낱말 길이로 무게) */
function containment(text: string, words: string[]): number {
  const total = words.reduce((s, w) => s + w.length, 0);
  if (total === 0) return 0;
  return words.filter((w) => wordIn(text, w)).reduce((s, w) => s + w.length, 0) / total;
}

function bigrams(s: string): Set<string> {
  const t = normalize(s);
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  if (t.length === 1) out.add(t);
  return out;
}

function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let common = 0;
  for (const x of a) if (b.has(x)) common++;
  return (2 * common) / (a.size + b.size);
}

/** 받침 번호 (한글이 아니면 -1, 받침 없으면 0) */
function finalOf(ch: string | undefined): number {
  const code = ch?.charCodeAt(0) ?? 0;
  return code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 : -1;
}

/** 한글 음절의 첫소리 번호 (한글이 아니면 -1) */
function initialOf(ch: string | undefined): number {
  const code = ch?.charCodeAt(0) ?? 0;
  return code >= 0xac00 && code <= 0xd7a3 ? Math.floor((code - 0xac00) / 588) : -1;
}

/** 가운데소리 번호 (한글이 아니면 -1) */
function vowelOf(ch: string | undefined): number {
  const code = ch?.charCodeAt(0) ?? 0;
  return code >= 0xac00 && code <= 0xd7a3 ? Math.floor(((code - 0xac00) % 588) / 28) : -1;
}

/** 어미 음절에 흔한 가운데소리 ㅏ ㅐ ㅓ ㅔ ㅕ ㅡ ㅣ — 했·해·었·음·쳤·치는 되고 화·호는 안 된다 */
const ENDING_VOWELS = new Set([0, 1, 4, 5, 6, 18, 20]);

const FINAL_M = 16; // ㅁ — 놓침·먹음 같은 명사형
const FINAL_SS = 20; // ㅆ — 했·었 같은 과거형

/** 활용 글자 뒤에 오는 어미 첫 글자 ("먹어서", "그려도", "보내고") */
const ENDING_FOLLOW = '다서고요니며도야라면는던기지게자';

/** 활용처럼 보이지만 이음말인 것 — "그림"이 "그래도"·"그리고"에 있다고 보지 않게 */
const CONNECTIVES = ['그래', '그러', '그런', '그렇', '그럼', '그리고'];

/**
 * 핵심 낱말이 기록에 있는지. 활용이 달라도 잡는다:
 * 세 글자 이상이면 끝 글자를 뗀 줄기("출근길" → "출근"), 두 글자이고 끝 글자가 명사형·과거형(받침 ㅁ·ㅆ)이면
 * 첫 글자 뒤에 첫소리가 같은 글자("놓침" ↔ "놓쳤다", "먹음" ↔ "먹었다"). 한 글자는 낱말로 있을 때만.
 */
export function keywordIn(text: string, keyword: string): boolean {
  if (keyword.length === 1) return singleIn(text, keyword);
  if (text.includes(keyword)) return true;
  if (keyword.length >= 3) return text.includes(keyword.slice(0, -1));
  const final = finalOf(keyword[1]);
  if (keyword.length !== 2 || (final !== FINAL_M && final !== FINAL_SS)) return false;
  for (let i = text.indexOf(keyword[0]); i >= 0; i = text.indexOf(keyword[0], i + 1)) {
    const next = text[i + 1];
    if (CONNECTIVES.some((w) => text.startsWith(w, i))) continue;
    if (initialOf(next) !== initialOf(keyword[1]) || !ENDING_VOWELS.has(vowelOf(next))) continue;
    // 활용이면 그 글자가 과거형(받침 ㅆ)이거나 낱말이 끝나거나 어미가 이어진다 — "심심"이 "점심시간"에 있다고 보지 않게
    const after = text[i + 2];
    if (finalOf(next) === FINAL_SS || finalOf(after) < 0 || ENDING_FOLLOW.includes(after)) return true;
  }
  return false;
}

function sentencesWithoutCounts(narrative: string[]): string[] {
  return narrative.filter((s) => !hasCountWord(s));
}

export class TranslationLibrary {
  private groups: SeedGroup[];

  constructor(entries: LibraryEntry[]) {
    const bySeed = new Map<string, SeedGroup>();
    for (const entry of entries) {
      let group = bySeed.get(entry.seedId);
      if (!group) {
        group = {
          seedId: entry.seedId,
          seed: entry.seed,
          keywords: entry.keywords,
          words: wordsOf(entry.seed),
          activities: new Set(entry.activities),
          concepts: conceptsOf(entry.seed),
          numbers: numbersIn(entry.seed),
          grams: bigrams(entry.seed),
          kind: entryKindByRules(entry.seed),
          entries: [],
        };
        bySeed.set(entry.seedId, group);
      }
      group.entries.push(entry);
    }
    this.groups = [...bySeed.values()];
  }

  get size(): number {
    return this.groups.reduce((s, g) => s + g.entries.length, 0);
  }

  get seedCount(): number {
    return this.groups.length;
  }

  /** 맞는 씨앗이 없으면 null — 그때는 키워드 엔진(mock)으로 넘긴다 */
  pick(query: LibraryQuery, random: () => number = Math.random): LibraryPick | null {
    // 한 일이 없는 기록("일 해야 되는데 너무 귀찮다")은 한 일이 없는 씨앗에서만, 한 일이 있는 기록은 그 밖에서만 고른다 —
    // 하기 싫다는 기록에 일을 끝낸 이야기가 붙지 않게 (docs/GAME_SYSTEM.md 23절). 한 일이 있는 기록은
    // 안 한 일 마디를 지운 글로 맞춘다 ("마감 끝냈는데 운동은 귀찮아서 안 감"이 운동 이야기를 받지 않게)
    const kind = query.kind ?? entryKindByRules(query.rawText, query.tags ?? []);
    const undone = isUndoneKind(kind);
    const source = undone ? query.rawText : doneTextOf(query.rawText);
    const userConcepts = conceptsOf(source);
    const central = userConcepts[0];
    // 줄임말 풀이와 활동의 흔한 표현을 덧붙인 글로 낱말을 맞춘다
    const text = `${expandSlang(source)} ${plainWordsOf(userConcepts)}`.trim();
    const userGrams = bigrams(source);
    const userNumbers = numbersIn(source);
    const userActivities = new Set(extractActivities(query.rawText, query.tags ?? []).map((h) => h.id));
    const userWords = wordsOf(source);
    const recent = query.recentTitles ?? [];
    const coveredByUser = (concept: string) => userConcepts.some((u) => relatedConcepts(u, concept));

    const candidates: { group: SeedGroup; score: number; full: boolean }[] = [];
    for (const group of this.groups) {
      if (!kindFits(group.kind, kind)) continue;
      const contained = containment(text, group.words);
      const inSeed = userWords.length ? containment(group.seed, userWords) : 0;
      const numbersOk = [...group.numbers].every((n) => userNumbers.has(n));
      const closeness = dice(userGrams, group.grams);

      if (central) {
        // 중심 활동이 같은 씨앗만, 그리고 씨앗이 기록에 없는 일 이야기가 아니게
        if (!group.concepts.some((c) => relatedConcepts(central, c))) continue;
        if (!coveredByUser(group.concepts[0])) continue;
        const exact = group.concepts.includes(central) ? 1 : 0.7;
        const covered = userConcepts.filter((u) => group.concepts.some((c) => relatedConcepts(u, c))).length / userConcepts.length;
        const extras = group.concepts.filter((c) => !coveredByUser(c)).length;
        const full = extras === 0 && numbersOk && contained >= FULL_CONTAINMENT;
        const score =
          exact + 0.5 * covered - 0.4 * extras + 0.6 * contained + 0.8 * inSeed + 0.3 * closeness + (numbersOk ? 0.1 : 0) + (full ? 0.2 : 0);
        candidates.push({ group, score, full });
        continue;
      }

      const anchors = group.keywords.filter((k) => !FILLERS.has(k));
      if (anchors.length > 0 && !anchors.some((k) => keywordIn(text, k))) continue;
      // 짧은 기록: 사용자 기록이 통째로 씨앗 안에 있고, 씨앗도 절반 가까이 기록 안에 있으면 brief로 쓴다
      const shortFit = inSeed >= FULL_CONTAINMENT && contained >= SHORT_MIN_CONTAINMENT;
      if (contained < MIN_CONTAINMENT && !shortFit) continue;
      // 긴 기록을 한 낱말짜리 씨앗이 가져가지 않게
      if (userWords.length >= LONG_RECORD_WORDS && inSeed < LONG_MIN_IN_SEED) continue;
      const sharedActivities = [...group.activities].filter((a) => userActivities.has(a)).length;
      if (group.activities.size > 0 && userActivities.size > 0 && sharedActivities === 0) continue;
      const score =
        contained + 0.5 * inSeed + 0.5 * closeness + (sharedActivities > 0 ? 0.2 : 0) + (numbersOk ? 0.1 : 0);
      candidates.push({ group, score, full: contained >= FULL_CONTAINMENT && numbersOk });
    }
    if (candidates.length === 0) return null;
    // 점수가 같으면 무작위 — 같은 기록이 와도 늘 같은 씨앗으로 가지 않게
    const jitter = new Map(candidates.map((c) => [c, random() * 1e-6]));
    candidates.sort((a, b) => b.score + jitter.get(b)! - (a.score + jitter.get(a)!));

    const usable = (c: (typeof candidates)[number]) =>
      c.group.entries.flatMap((entry): LibraryPick[] => {
        if (c.full) return [{ entry, mode: 'full', narrative: entry.narrative, score: c.score }];
        if (hasCountWord(entry.title)) return [];
        const lines = sentencesWithoutCounts(entry.narrative).slice(0, 1);
        return lines.length ? [{ entry, mode: 'brief', narrative: lines, score: c.score }] : [];
      });

    // 가장 가까운 씨앗의 변주를 최근에 다 받았으면 비슷하게 가까운 씨앗까지만 본다 (훨씬 먼 씨앗으로 가지 않게)
    const tier = candidates.filter((c) => c.score >= candidates[0].score * NEAR_TIER);
    let fallback: LibraryPick[] | null = null;
    for (const candidate of tier) {
      const picks = usable(candidate);
      if (picks.length === 0) continue;
      fallback ??= picks;
      const fresh = picks.filter((p) => !recent.includes(p.entry.title));
      if (fresh.length) return fresh[Math.floor(random() * fresh.length)];
    }
    if (!fallback) return null;
    // 가장 가까운 씨앗의 변주를 다 최근에 받았다 — 가장 오래전에 받은 것
    return fallback.reduce((oldest, p) => (recent.indexOf(p.entry.title) > recent.indexOf(oldest.entry.title) ? p : oldest));
  }
}

/** server/translations/<테마>/library.jsonl 또는 .jsonl.gz를 읽는다. 파일이 없으면 null */
export function loadTranslationLibrary(dir: string, theme: string): TranslationLibrary | null {
  const base = path.resolve(dir, theme);
  const plain = path.join(base, 'library.jsonl');
  const gz = `${plain}.gz`;
  let text: string;
  if (existsSync(plain)) text = readFileSync(plain, 'utf8');
  else if (existsSync(gz)) text = gunzipSync(readFileSync(gz)).toString('utf8');
  else return null;
  const entries = text
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as LibraryEntry)
    .filter((e) => e.theme === theme);
  return entries.length ? new TranslationLibrary(entries) : null;
}
