/**
 * 광장 화면 글 — 날짜·가격·지역 표기, 윤슬의 말, "○○ 기록에 맞춰 골랐어요" 한 줄.
 * 글 내용(제목·본문)은 쓴 사람 글 그대로이고, 여기서는 그 둘레의 이름표만 만든다.
 */
import {
  type HeroMood,
  type HeroMoodResult,
  type HobbyId,
  type PlazaDetail,
  type PlazaKind,
  type PlazaMe,
  type PlazaPhoto,
  type PlazaPost,
  type Skill,
  hobbyOf,
  isOnline,
  plazaNearness,
  regionName,
} from '../../../packages/shared/src';

/** 내 과외 글이 나이 구간 때문에 남에게 감춰졌을 때 (PlazaPost.hiddenForAge) */
const HIDDEN_FOR_AGE = '과외 글은 만 19세 이상만 올려요.\n지금은 나에게만 보여요.';

/** 목록 상태 (개발 때 ?view=로 억지로 고를 수 있다) */
export type PlazaView = 'full' | 'loading' | 'empty' | 'error';

export const PLAZA_VIEWS: readonly PlazaView[] = ['full', 'loading', 'empty', 'error'];

/** 목록 상태마다 윤슬이 하는 말 (full·empty는 모습마다 다르다 → plazaOpeningLine·PLAZA_EMPTY_LINE) */
export const PLAZA_VIEW_LINE: Record<Exclude<PlazaView, 'full' | 'empty'>, string> = {
  loading: '광장 한 바퀴 도는 중',
  error: '길이 막혔어. 다시 가 볼까?',
};

/**
 * 소식이 없을 때 윤슬의 말 — 모습에 맞춘다. 전에는 하나("오늘은 조용하네. 쉬자")라서 활기찬 윤슬도 쉬자고 했다
 * (2026-12-09 점검). 비어 있다고 아쉬워하거나 글을 올리라고 재촉하지 않는다. 말풍선 한 줄에 들게 예전 말(12자) 길이로.
 */
export const PLAZA_EMPTY_LINE: Record<HeroMood, string> = {
  lively: '조용하네. 기운 넘쳐!',
  rest: '오늘은 조용하네. 쉬자',
  stiff: '조용하네. 기지개 켜자',
  full: '조용하네. 천천히 보자',
  tired: '조용하네. 쉬어 가자',
  recover: '조용하네. 땀 식히자',
};

/** 목록 상태와 모습에 맞는 윤슬의 말 (튜토리얼 안내·카드를 지날 때의 말은 부르는 쪽이 고른다) */
export function plazaViewLine(view: PlazaView, heroMood: HeroMoodResult): string {
  if (view === 'full') return plazaOpeningLine(heroMood);
  if (view === 'empty') return PLAZA_EMPTY_LINE[heroMood.mood];
  return PLAZA_VIEW_LINE[view];
}

const OPENING: Record<HeroMood, string> = {
  lively: '오늘은 어디 구경 가 볼까?',
  rest: '눈 비비며 한 바퀴만 볼까',
  stiff: '구경하면서 좀 걸어 볼까?',
  full: '배부르니 천천히 둘러보자',
  tired: '앉아서 구경만 해도 괜찮아',
  recover: '땀 흘린 김에 구경 가자!',
};

/**
 * 광장에 들어왔을 때 윤슬의 첫마디. 개운한 회복이고 오늘 뛴 거리가 기록에 있으면 그 거리를 말한다
 * (시안: "5km 뛴 김에 구경 가자!"). 원문은 소유자 화면 안에서 숫자 하나만 읽고 밖으로 내보내지 않는다.
 */
export function plazaOpeningLine(heroMood: HeroMoodResult): string {
  if (heroMood.mood === 'recover') {
    for (const record of heroMood.evidence) {
      const text = record.rawText ?? '';
      const km = text.match(/(\d+(?:\.\d+)?)\s*(?:km|킬로)/i)?.[1];
      if (km && /뛰|뛴|달리|달린|러닝|조깅/.test(text)) return `${km}km 뛴 김에 구경 가자!`;
    }
  }
  return OPENING[heroMood.mood];
}

const names = (ids: readonly HobbyId[]) => ids.map((id) => hobbyOf(id).name).join(', ');

/** "러닝 Lv 8" — 내 숙련도의 레벨을 붙인다 (이 기기에 그 숙련도가 아직 없으면 "러닝 기록") */
const skillNames = (ids: readonly HobbyId[], skills: readonly Pick<Skill, 'hobbyId' | 'level'>[]) =>
  ids
    .map((id) => {
      const level = skills.find((s) => s.hobbyId === id)?.level;
      return level ? `${hobbyOf(id).name} Lv ${level}` : `${hobbyOf(id).name} 기록`;
    })
    .join(', ');

/**
 * "러닝 Lv 8, 통기타 Lv 3에 맞춰 골랐어요" — 서버가 차례를 정할 때 쓴 취미 그대로 (내 숙련도 → 내가 더한 것).
 * 레벨은 내 숙련도(기록에서 자란 것)라 소유자 화면에만 보인다. 광장 글·광고에는 취미 이름만 간다.
 */
export function plazaBasisLine(me: PlazaMe, skills: readonly Pick<Skill, 'hobbyId' | 'level'>[] = []): string | null {
  const record = me.recordHobbies.slice(0, 3);
  const added = me.hobbies.filter((h) => !record.includes(h)).slice(0, 3);
  if (record.length > 0 && added.length > 0) return `${skillNames(record, skills)}, 관심 취미 ${names(added)}에 맞춰 골랐어요`;
  if (record.length > 0) return `${skillNames(record, skills)}에 맞춰 골랐어요`;
  if (added.length > 0) return `관심 취미 ${names(added)}에 맞춰 골랐어요`;
  return me.region ? `${regionName(me.region)} 근처 소식부터 보여 줘요` : null;
}

/** 이 글이 나와 맞는 까닭 한 줄 (카드). 차례를 정한 규칙(plazaTier)과 같은 것만 말한다 */
export function plazaWhy(post: PlazaPost, me: PlazaMe): { icon: 'spark' | 'pin'; text: string } | null {
  const hobby = hobbyOf(post.hobbyId).name;
  if (me.recordHobbies.includes(post.hobbyId)) return { icon: 'spark', text: `${hobby} 기록과 이어져요` };
  if (me.hobbies.includes(post.hobbyId)) return { icon: 'spark', text: `관심 취미 ${hobby}` };
  if (isOnline(post.detail)) return { icon: 'pin', text: '온라인으로 함께해요' };
  if (post.region && plazaNearness(post, me) === 'here') return { icon: 'pin', text: `${regionName(post.region)} 소식이에요` };
  return null;
}

/** 카드가 화면 가운데를 지날 때 윤슬의 말 — 종류마다 하나. 광고에는 없다 */
const QUIP: Record<PlazaKind, string> = {
  meetup: '같이 하면 더 재밌겠다!',
  race: '무대도 모험이지!',
  used: '필요한 사람한테 가면 좋겠다',
  lesson: '천천히 배워 보자',
};

export function plazaQuip(post: PlazaPost): string {
  return QUIP[post.kind];
}

/** "망원동 모험가 님"의 뒷부분: 과외는 선생님 */
export function authorLabel(post: PlazaPost): string {
  return `${post.author.name} ${post.kind === 'lesson' ? '선생님' : '님'}`;
}

/** "마포구" / "온라인" */
export function placeLabel(post: Pick<PlazaPost, 'region' | 'detail'>): string {
  if (isOnline(post.detail)) return '온라인';
  return post.region ? regionName(post.region) : '';
}

/** 중고 가격·과외 수업료 */
export function priceLabel(detail: PlazaDetail): { figure: string; unit: string } | null {
  if (detail.kind === 'used') return detail.price === 0 ? { figure: '나눔', unit: '' } : { figure: formatWon(detail.price), unit: '원' };
  if (detail.kind === 'lesson' && detail.price !== null) {
    return detail.price === 0 ? { figure: '무료', unit: '' } : { figure: formatWon(detail.price), unit: '원' };
  }
  return null;
}

/** 닫힌 글의 이름표 */
export function stateLabel(post: PlazaPost): string | null {
  if (post.takenDown) return '내린 글';
  if (post.state === 'reviewing') return '검토 중';
  if (post.state === 'closed') return post.kind === 'used' ? '판매 완료' : '마감';
  return null;
}

/** 운영자가 확인하기 전 사진의 이름표 (쓴 사람에게만 — 남에게는 사진이 오지 않는다) */
const PHOTO_PENDING_LABEL = '확인 중';

/** 사진 한 장 위의 알약. 닫은 글의 사진은 운영자 목록에서 빠져 더 확인하지 않으니 "확인 중"이라고 하지 않는다 */
export function photoStateLabel(post: Pick<PlazaPost, 'state'>, photo: PlazaPhoto | undefined): string | null {
  return photo?.pending && post.state !== 'closed' ? PHOTO_PENDING_LABEL : null;
}

/** 카드 사진 위 알약은 하나 — 글의 상태가 먼저, 없으면 첫 사진이 확인 중인지 */
export function photoPillLabel(post: PlazaPost): string | null {
  return stateLabel(post) ?? photoStateLabel(post, post.photos[0]);
}

/**
 * 쓴 사람에게만 보이는 설명 줄 (글 화면·내 글 목록). 나만 볼 수 있는 글이면 "모두에게 보여요"를 말하지 않는다.
 */
export function ownerNotes(post: PlazaPost): string[] {
  const notes: string[] = post.hiddenForAge ? [HIDDEN_FOR_AGE] : [];
  if (post.takenDown) notes.push('광장 규칙에 맞지 않아 운영자가 내렸어요. 나만 볼 수 있어요.');
  else if (post.state === 'reviewing') notes.push('신고가 쌓여 운영자가 살펴보는 중이에요. 그동안은 나만 볼 수 있어요.');
  else if (!post.hiddenForAge && post.photos.some((p) => photoStateLabel(post, p))) notes.push('사진은 운영자가 확인하면 모두에게 보여요.');
  if (post.rejectedPhotos) notes.push(`광장에 맞지 않는 사진 ${post.rejectedPhotos}장을 내렸어요.`);
  return notes;
}

/** 글을 올리거나 고친 뒤의 토스트 */
export function sentToast(post: Pick<PlazaPost, 'photos'>, edited: boolean): string {
  if (post.photos.some((p) => p.pending)) {
    return edited
      ? '고친 글을 올렸어요. 새 사진은 확인한 뒤에 모두에게 보여요.'
      : '광장에 올렸어요. 사진은 확인한 뒤에 모두에게 보여요.';
  }
  return edited ? '고친 글을 올렸어요.' : '광장에 올렸어요. 글을 올려도 경험치는 그대로예요.';
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function localDate(iso: string): Date {
  const [d, t = '00:00'] = iso.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [hh, mm] = t.split(':').map(Number);
  return new Date(y, m - 1, day, hh, mm);
}

/** "12월 4일 금요일 오후 8시" */
export function formatWhen(iso: string): string {
  const d = localDate(iso);
  const h = d.getHours();
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const min = d.getMinutes() ? ` ${d.getMinutes()}분` : '';
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEKDAYS[d.getDay()]}요일 ${ampm} ${h12}시${min}`;
}

/** "오후 2시" */
export function formatTime(iso: string): string {
  const d = localDate(iso);
  const h = d.getHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h < 12 ? '오전' : '오후'} ${h12}시${d.getMinutes() ? ` ${d.getMinutes()}분` : ''}`;
}

/** 대회 날짜 칸: "3.21" + "일요일" */
export function raceDateParts(iso: string): { figure: string; weekday: string } {
  const d = localDate(iso);
  return { figure: `${d.getMonth() + 1}.${d.getDate()}`, weekday: `${WEEKDAYS[d.getDay()]}요일` };
}

/** 오늘(yyyy-mm-dd)부터 그날까지 남은 날 */
export function daysUntil(iso: string, today: string): number {
  return Math.round((localDate(iso.slice(0, 10)).getTime() - localDate(today).getTime()) / 86_400_000);
}

/** "120,000" (Hermes의 Intl 지원에 기대지 않는다) */
export function formatWon(price: number): string {
  return String(Math.round(price)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
