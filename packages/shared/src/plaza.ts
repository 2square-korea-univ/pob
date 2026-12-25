/**
 * 광장 사용자 글 — 모임·대회·중고·과외 (2026-12-08 오너 결정: 광장 정보는 사용자가 직접 올린다).
 * 서버(검증·정렬)와 앱(글쓰기 미리 검사·카드)이 같은 규칙을 본다. 설계: docs/PRODUCT_SPEC.md 6.4, docs/PRIVACY_AND_SAFETY.md 7절.
 *
 * 글을 올리거나 연락하는 것은 보상(경험치·능력치·전리품)이 아니다 — 도배를 부르지 않게. 모임에 다녀와 기록하면 보통 기록 보상을 받는다.
 */
import { type HobbyId, hobbyOf, isHobbyId } from './hobbies';
import { findPrivacyMatches, detectPrivacyWarnings } from './privacy';
import type { LootSlot } from './themes/slots';
import type { PrivacyWarning } from './types';
import { type RegionKey, sidoOf } from './plazaRegions';

export * from './plazaRegions';

// ── 종류 ──

export const PLAZA_KINDS = ['meetup', 'race', 'used', 'lesson'] as const;
export type PlazaKind = (typeof PLAZA_KINDS)[number];

export const PLAZA_KIND_LABEL: Record<PlazaKind, string> = {
  meetup: '모임',
  race: '대회',
  used: '중고',
  lesson: '과외',
};

export function isPlazaKind(value: unknown): value is PlazaKind {
  return typeof value === 'string' && (PLAZA_KINDS as readonly string[]).includes(value);
}

/** 쓴 사람이 글을 닫을 때의 말 */
export function plazaCloseLabel(kind: PlazaKind): string {
  return kind === 'used' ? '판매 완료' : '마감';
}

// ── 취미 ──
// 취미 사전은 숙련도와 같다 (hobbies.ts) — 글의 취미 태그, 관심 취미, 광고 칸이 같은 id를 쓴다.
export * from './hobbies';

/** 사진 없는 글의 그림: 종류보다 취미가 먼저 */
const KIND_ART: Record<PlazaKind, LootSlot> = {
  meetup: 'friend',
  race: 'done',
  used: 'tidy',
  lesson: 'study',
};

export function plazaArt(kind: PlazaKind, hobbyId: HobbyId): LootSlot {
  return isHobbyId(hobbyId) ? hobbyOf(hobbyId).art : KIND_ART[kind];
}

// ── 글 모양 ──

/** 현지 시각 "yyyy-mm-ddThh:mm" (기기와 서버가 같은 시간대라고 본다 — 지금은 한국) */
export type LocalDateTime = string;

export const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/**
 * 종류마다 다른 칸. online이면 지역이 없어도 된다 (중고는 늘 만나서 거래).
 * 과외 price가 null이면 "수업료는 연락해서".
 */
export type PlazaDetail =
  | { kind: 'meetup'; startsAt: LocalDateTime; online: boolean }
  | { kind: 'race'; startsAt: LocalDateTime; online: boolean }
  | { kind: 'used'; price: number }
  | { kind: 'lesson'; subject: string; online: boolean; price: number | null };

export function isOnline(detail: PlazaDetail): boolean {
  return detail.kind !== 'used' && detail.online;
}

/** 모임·대회 시각 (중고·과외는 없음) */
export function startsAtOf(detail: PlazaDetail): LocalDateTime | null {
  return detail.kind === 'meetup' || detail.kind === 'race' ? detail.startsAt : null;
}

export const PLAZA_LIMITS = {
  title: 40,
  body: 1000,
  contact: 200,
  subject: 30,
  /** 원 */
  price: 10_000_000,
  photos: 3,
  /** 지운 뒤 사진 한 장 (바이트) */
  photoBytes: 3 * 1024 * 1024,
} as const;

/** 글쓰기에서 보내는 것 */
export interface PlazaPostDraft {
  hobbyId: HobbyId;
  /** 온라인이면 null일 수 있다 */
  region: RegionKey | null;
  title: string;
  body: string;
  /** 연락 방법 (오픈채팅 링크 등) — "연락하기"를 누른 사람에게만 보인다 */
  contact: string;
  photoIds: string[];
  detail: PlazaDetail;
  /** 과외: 쓴 사람이 성인이라는 확인 */
  adultConfirmed: boolean;
}

export interface PlazaPhoto {
  id: string;
  /** 서버 기준 경로 (/plaza/photos/:id) — 앱이 API 주소를 붙인다 */
  path: string;
  width: number;
  height: number;
}

/** 쓴 사람에게만 'reviewing'(신고·운영자로 숨겨져 검토 중)이 보인다 */
export type PlazaPostState = 'open' | 'closed' | 'reviewing';

export interface PlazaPost {
  id: string;
  kind: PlazaKind;
  hobbyId: HobbyId;
  region: RegionKey | null;
  title: string;
  body: string;
  photos: PlazaPhoto[];
  detail: PlazaDetail;
  state: PlazaPostState;
  author: { name: string; isMine: boolean };
  /** 내 글인데 내 나이 구간으로는 올릴 수 없는 종류라 남에게 감췄다 (age.ts showsPlazaPost) */
  hiddenForAge?: true;
  createdAt: string;
  updatedAt: string;
}

/** 광장 광고 칸 — 운영자가 넣는다. 누르거나 사도 보상은 그대로 */
export interface PlazaAd {
  id: string;
  advertiser: string;
  brandMark: string;
  title: string;
  meta: string;
  /** 왜 보이는지 — 취미 수준으로만 ("러닝 기록이 있어서 보여요") */
  why: string;
  whyDetail: string;
  cta: string;
  url: string | null;
}

/** 내 광장 설정 */
export interface PlazaMe {
  region: RegionKey | null;
  /** 내가 더한 취미 */
  hobbies: HobbyId[];
  /** 내 숙련도의 취미 — 기록에서 자란 것 (많이 자란 순, skills.ts skillBook 차례). 레벨은 앱이 숙련도에서 붙인다 */
  recordHobbies: HobbyId[];
  suspended: boolean;
}

// ── 찾기 차례 ──

export interface PlazaViewer {
  region: RegionKey | null;
  hobbies: readonly HobbyId[];
}

export type PlazaNearness = 'here' | 'near' | 'far';

/** 온라인이거나 내 시·군·구면 here, 같은 시·도면 near */
export function plazaNearness(post: Pick<PlazaPost, 'region' | 'detail'>, viewer: PlazaViewer): PlazaNearness {
  if (isOnline(post.detail) || !post.region || !viewer.region) return 'here';
  if (post.region === viewer.region) return 'here';
  return sidoOf(post.region) === sidoOf(viewer.region) ? 'near' : 'far';
}

/**
 * 보여 주는 차례 (작을수록 먼저): 가까움 → 내 취미. 같은 칸은 새 글이 먼저(서버).
 * 인기·참가 인원·조회수는 차례에 쓰지 않는다 — 비교하지 않는다.
 */
export function plazaTier(post: Pick<PlazaPost, 'region' | 'detail' | 'hobbyId'>, viewer: PlazaViewer): number {
  const near = { here: 0, near: 2, far: 4 }[plazaNearness(post, viewer)];
  return near + (viewer.hobbies.includes(post.hobbyId) ? 0 : 1);
}

// ── 글 검사 ──

/** 사고팔 수 없는 물건 (중고·과외 글) */
const BANNED_ITEMS: Record<string, readonly string[]> = {
  술: ['소주', '맥주', '막걸리', '양주', '위스키', '보드카', '데킬라', '사케', '고량주', '전통주', '주류', '하이볼', '와인'],
  담배: ['담배', '궐련', '니코틴', '베이프'],
  의약품: ['의약품', '처방약', '상비약', '다이어트약', '수면제', '진통제', '항생제', '비아그라', '시알리스', '스테로이드', '주사기'],
  무기: ['도검', '진검', '장검', '석궁', '공기총', '가스총', '엽총', '총기', '실탄', '전기충격기', '너클', '삼단봉'],
  개인정보: ['개인정보', '주민등록', '주민번호', '신분증', '계정 판매', '아이디 판매', '계정 양도', '통장 판매', '대포통장', '대포폰', '유심 판매'],
};

/** 어느 글에도 쓸 수 없는 낱말 */
const BANNED_WORDS: Record<string, readonly string[]> = {
  마약: ['마약', '대마', '필로폰', '엑스터시'],
  도박: ['도박', '스포츠토토', '사설토토', '토토 사이트', '바카라'],
  성매매: ['조건만남', '성매매', '원조교제'],
  욕설: ['씨발', '시발', 'ㅅㅂ', '병신', '개새끼', '좆', '지랄', '미친놈', '미친년'],
};

/** 금지 낱말을 품었지만 뜻이 다른 말 (낱말 경계가 없는 한국어라 글자 맞춤이 잘못 잡는 것만) */
const OTHER_WORDS = [
  '와인잔', '와인 잔', '맥주잔', '맥주 잔', '소주잔', '소주 잔', '와인 오프너', '와인오프너',
  '마약김밥', '마약 김밥', '마약떡볶이', '마약 떡볶이', '마약베개', '마약 베개', '마약토스트', '마약 토스트', '마약옥수수',
  '시발점', '시발역',
];

/** 앞 낱말의 끝과 뒤 낱말의 처음이 이어져 생긴 것 — "도시발레", "포도박사", "고구마약과". 앞뒤 글자로 가른다 */
const ACROSS_WORDS = new RegExp(
  [
    '(?<=[도다역택잠혹표즉동임전게출접몹낚무제일당가감실정공수상\\d])시발(?=[전레랄견표명굴매행송령급동화]|라드|자국|걸음|끝|가락|바닥|목|길)',
    // "저녁 7시발 기차"
    '(?<=\\d)시발(?=\\s*(?:버스|열차|기차|전철|지하철|비행기|항공|배편|막차|첫차|고속|ktx|srt|KTX|SRT|[가-힣]{2,4}행))',
    '(?<=[저가날솜글불맵말])씨발(?=[견표휘랄레음끝]|라드|자국|걸음)',
    '도박(?=물관|람회)|(?<=[가-힣])도박(?=수(?!익|수료)|자(?![금본동리]))|(?<=[포파지독속태온각완])도박(?=사(?!이)|쥐|스|살)',
    '대마(?=법|왕|녀|라톤|스터|음(?!료)|을|카롱|린|트|켓|술|당|감|지막|들렌|이크)|(?<=[가-힣])대마(?=다|루)|' +
      '대마도(?!매|\\s*(?:팝|팔아|팔고|팔게|판매(?!장)|구해|구합|구매|드려|드립|있어요|있습|삽니|사요|취급|거래|문의|텔레|도매))',
    '(?<=고구|치|장|하|엄|꼬|이|도|화)마약(?=과|속|국|손|사(?!범)|수터|식|밥|쑥|초|재|방)',
    '(?<=[간질꽃물유리발견염성])병신(?=[청고호상기발규약])|(?<=아)지랄(?=라)',
  ].join('|'),
  'g',
);

const ACCOUNT_NEAR_BANK =
  /(?:계좌|입금|송금|은행|뱅크|농협|국민|신한|우리|하나|기업|새마을|우체국|카카오뱅크|토스뱅크)[^\n\d]{0,12}(\d[\d\s-]{8,}\d)/;
const DASHED_DIGITS = /(?<![\d-])\d{2,6}-\d{2,6}-\d{2,8}(?:-\d{1,3})?(?![\d-])/g;
const OPEN_CHAT = /open\.kakao\.com|오픈\s?채팅\s?(?:링크|주소)?\s*[:：]?\s*https?:/i;

const digitsIn = (s: string) => s.replace(/\D/g, '').length;

export type PlazaProblem =
  | { kind: 'contact_in_text'; what: 'phone' | 'account' | 'openchat' }
  | { kind: 'banned_item'; category: string; word: string }
  | { kind: 'banned_word'; category: string; word: string };

function contactProblems(text: string): PlazaProblem[] {
  const out: PlazaProblem[] = [];
  const phones = findPrivacyMatches(text)
    .filter((m) => m.kind === 'phone')
    .map((m) => m.text);
  if (phones.length > 0) out.push({ kind: 'contact_in_text', what: 'phone' });
  const notPhone = (s: string) => !phones.some((p) => p.includes(s) || s.includes(p));
  const bank = text.match(ACCOUNT_NEAR_BANK)?.[1];
  const dashed = [...text.matchAll(DASHED_DIGITS)].some(
    (m) => digitsIn(m[0]) >= 10 && digitsIn(m[0]) <= 16 && notPhone(m[0]),
  );
  if ((bank && digitsIn(bank) >= 10 && notPhone(bank.trim())) || dashed) out.push({ kind: 'contact_in_text', what: 'account' });
  if (OPEN_CHAT.test(text)) out.push({ kind: 'contact_in_text', what: 'openchat' });
  return out;
}

function wordsIn(text: string, table: Record<string, readonly string[]>) {
  const cleaned = OTHER_WORDS.reduce((t, w) => t.split(w).join(' '), text).replace(ACROSS_WORDS, ' ');
  return Object.entries(table).flatMap(([category, words]) =>
    words.filter((word) => cleaned.includes(word)).map((word) => ({ category, word })),
  );
}

/** 어느 글에도 쓸 수 없는 낱말이 들었나 — 닉네임도 이 목록을 쓰고 더 엄한 목록(nicknameWords.ts)을 더한다. 닉네임에는 띄어쓰기가 없어 낱말의 띄어쓰기도 뗀다 */
export function hasBannedWord(text: string): boolean {
  const table = Object.values(BANNED_WORDS).flat();
  return wordsIn(text, { words: [...table, ...table.map((w) => w.replace(/\s/g, ''))] }).length > 0;
}

/**
 * 올릴 수 없는 까닭 — 서버가 막고(400), 앱은 쓰는 동안 같은 함수로 미리 알려 준다.
 * 전화·계좌·오픈채팅 주소는 연락 칸으로 (연락 칸은 "연락하기"를 누른 사람에게만 보인다).
 * 금지 품목은 사고파는 글(중고·과외)에만, 금지 낱말은 모든 글에.
 */
export function plazaProblems(kind: PlazaKind, texts: readonly string[]): PlazaProblem[] {
  const text = texts.join('\n');
  const items =
    kind === 'used' || kind === 'lesson'
      ? wordsIn(text, BANNED_ITEMS).map((w): PlazaProblem => ({ kind: 'banned_item', ...w }))
      : [];
  const words = wordsIn(text, BANNED_WORDS).map((w): PlazaProblem => ({ kind: 'banned_word', ...w }));
  return [...contactProblems(text), ...items, ...words];
}

export function plazaProblemMessage(problem: PlazaProblem): string {
  switch (problem.kind) {
    case 'contact_in_text':
      return {
        phone: '전화번호는 본문 대신 연락 칸에 적어 주세요. 연락 칸은 "연락하기"를 누른 사람에게만 보여요.',
        account: '계좌번호는 본문 대신 연락 칸에 적어 주세요. 돈은 직접 확인한 뒤에 주고받아요.',
        openchat: '오픈채팅 주소는 본문 대신 연락 칸에 적어 주세요.',
      }[problem.what];
    case 'banned_item':
      return `광장에서는 ${problem.category}처럼 사고팔 수 없는 물건이 있어요. ("${problem.word}")`;
    case 'banned_word':
      return `광장에 올릴 수 없는 낱말이 있어요. ("${problem.word}")`;
  }
}

/**
 * 올려도 되지만 한 번 더 보면 좋은 것 (주소·회사·학교·이름·건강) — 기존 감지기 그대로, 막지 않는다.
 * 전화·계좌는 plazaProblems가 맡고, 금액("5만원")은 중고 가격이라 여기서 빼 둔다.
 */
/** 광장 글에서 보는 말 — 기록 화면의 "모험의 무대" 같은 말 대신 광장 글에 맞게 */
const PLAZA_PRIVACY_MESSAGE: Partial<Record<PrivacyWarning['kind'], string>> = {
  address: '집 주소처럼 보이는 표현이 있어요. 광장에는 시·구까지만 적고, 정확한 장소는 연락해서 정해요.',
  organization: '회사나 학교 이름이 보여요. 꼭 필요하지 않다면 빼도 좋아요.',
  name: '다른 사람 이름일 수 있는 표현이 있어요. 그 사람이 괜찮다고 할 때만 적어요.',
  medical: '건강과 관련된 내용이 있어요. 원하는 만큼만 적어요.',
};

export function plazaPrivacyWarnings(texts: readonly string[]): PrivacyWarning[] {
  return detectPrivacyWarnings(texts.join('\n'))
    .filter((w) => w.kind !== 'phone' && w.kind !== 'financial')
    .map((w) => ({ ...w, message: PLAZA_PRIVACY_MESSAGE[w.kind] ?? w.message }));
}

// ── 신고 ──

export const PLAZA_REPORT_REASONS = ['spam', 'scam', 'banned', 'abuse', 'minor', 'privacy', 'other'] as const;
export type PlazaReportReason = (typeof PLAZA_REPORT_REASONS)[number];

export const PLAZA_REPORT_LABEL: Record<PlazaReportReason, string> = {
  spam: '광고나 도배예요',
  scam: '사기가 의심돼요',
  banned: '사고팔 수 없는 물건이에요',
  abuse: '욕설이나 괴롭힘이 있어요',
  minor: '미성년자에게 위험해 보여요',
  privacy: '다른 사람의 개인정보가 있어요',
  other: '그 밖의 문제예요',
};

/** 서로 다른 사람의 신고가 이만큼 쌓이면 글을 숨기고 운영자 검토로 보낸다 */
export const PLAZA_REPORT_HIDE_AT = 3;
