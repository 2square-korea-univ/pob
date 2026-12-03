/**
 * 광장 목업 — 서버에 광장 API가 생기기 전까지 쓰는 화면 데이터 (시안 F connect.html).
 *
 * 광장은 내 취미 기록과 이어지는 모임·대회·중고·과외 소식, 그리고 "광고" 표시를 단 광고를 보여 준다.
 * 광고는 표시를 숨기지 않고, 누르거나 사는 것을 경험치·능력치 조건으로 삼지 않는다.
 * 순위나 인원 비교는 없다 — 사람 수는 "+n 함께해요"처럼 함께하는 쪽으로만 적는다.
 *
 * API가 생기면 `loadPlazaFeed()`를 서버 호출로 바꾼다. 화면은 `PlazaFeed` 모양만 본다.
 */
import type { ImageSourcePropType } from 'react-native';

import type { HeroMood, HeroMoodResult, StatKey } from '../../packages/shared/src';
import { SKILLS } from './fMock';

export type PlazaKind = 'meetup' | 'race' | 'used' | 'lesson';

export const PLAZA_KINDS: readonly PlazaKind[] = ['meetup', 'race', 'used', 'lesson'];

export const PLAZA_KIND_LABEL: Record<PlazaKind, string> = {
  meetup: '모임',
  race: '대회',
  used: '중고',
  lesson: '과외',
};

export interface PlazaPhoto {
  source: ImageSourcePropType;
  alt: string;
  /** 사진에서 화면 가운데에 둘 곳 (%, 시안의 object-position) */
  focus?: { x: number; y: number };
}

export interface PlazaPerson {
  name: string;
  /** 동그라미 바탕색을 고르는 능력치 (사람 사이 순서나 점수가 아니다) */
  stat: StatKey;
  /** 크루장, 길잡이 */
  role?: string;
}

export interface PlazaGain {
  label: string;
  stat: StatKey;
}

interface PlazaBase {
  id: string;
  title: string;
  /** 이 카드가 화면 가운데를 지날 때 윤슬이 하는 말. 광고에는 없다 — 윤슬은 광고를 거들지 않는다. */
  quip?: string;
}

/** 모임: 사진(없을 수 있음), 제목, 언제·어디, 나와 맞는 이유, 함께하는 사람, 오르는 값, 버튼 하나 */
export interface PlazaGathering extends PlazaBase {
  type: 'gathering';
  kind: 'meetup';
  photo?: PlazaPhoto;
  /** 로컬 시각 yyyy-mm-ddThh:mm */
  startsAt: string;
  place: string;
  detail?: string;
  why: { icon: 'spark' | 'leaf'; text: string };
  /** 얼굴로 보여 줄 사람 (앞에서 셋까지) */
  people: PlazaPerson[];
  /** 함께하는 사람 전체 (people 포함) */
  total: number;
  /** 화면 읽기용: "함께 달리는 사람 12명" */
  peopleNoun: string;
  /** 참가하면 오르는 값 */
  gains: PlazaGain[];
  action: { label: string; tone: 'ink' | 'line' };
}

/** 대회: 날짜 칸이 그림이다 */
export interface PlazaRace extends PlazaBase {
  type: 'race';
  kind: 'race';
  /** yyyy-mm-dd */
  date: string;
  /** "여의도 출발, 오전 8시" */
  meta: string;
  /** 접수 마감 yyyy-mm-dd */
  closesOn: string;
  /** 접수한 파티원 */
  party: PlazaPerson[];
}

/** 중고·과외: 반쪽 카드 */
export interface PlazaListing extends PlazaBase {
  type: 'listing';
  kind: 'used' | 'lesson';
  photo?: PlazaPhoto;
  /** 원 */
  price: number;
  who: PlazaPerson & { label: string };
}

export type PlazaItem = PlazaGathering | PlazaRace | PlazaListing;

export interface PlazaAd {
  id: string;
  advertiser: string;
  /** 브랜드 네모 칸 글자 */
  brandMark: string;
  title: string;
  meta: string;
  /** 왜 보이는지 (내 기록 중 무엇 때문에) */
  why: string;
  /** 왜 보이는지를 누르면 펼치는 설명 */
  whyDetail: string;
  cta: string;
}

export interface PlazaFeed {
  /** "마포구 근처" */
  area: string;
  /** 빈 상태 문구용 "마포구" */
  areaName: string;
  /** 어떤 숙련도에 맞춰 골랐는지 (fMock SKILLS id) */
  skillIds: string[];
  items: PlazaItem[];
  /** 전체 보기에서 첫 카드 다음에 한 번 */
  ad: PlazaAd | null;
}

const PHOTO = {
  run: require('../../assets/plaza/run.jpg'),
  guitars: require('../../assets/plaza/guitars.jpg'),
  frets: require('../../assets/plaza/frets.jpg'),
  hikers: require('../../assets/plaza/hikers.jpg'),
} as const;

/** 사진 출처 — 화면 맨 아래에 그대로 적는다 (assets/plaza/CREDITS.md) */
export const PLAZA_CREDITS: readonly { author: string; license: string; url: string }[] = [
  {
    author: 'Petar Milošević',
    license: 'CC BY-SA 4.0',
    url: 'https://commons.wikimedia.org/wiki/File:Human_running_gait_-_terminal_swing_to_heel_strike_(runner_with_Asics_Metaspeed_Edge_Paris_-_2024_Ljubljana_Marathon).jpg',
  },
  {
    author: 'Marko Milivojevic',
    license: 'CC0',
    url: 'https://commons.wikimedia.org/wiki/File:Bra%C4%8D_and_%C4%8Celo_on_the_sofa_(2019-04-20_16.48.01_by_Marko_Milivojevic_@PIXNIO_2592510).jpg',
  },
  {
    author: 'Marko Milivojevic',
    license: 'CC0',
    url: 'https://commons.wikimedia.org/wiki/File:Bra%C4%8D_played_in_the_tamburica_ensemble_(2019-04-20_16.52.09_by_Marko_Milivojevic_@PIXNIO_2592516).jpg',
  },
  {
    author: 'iMahesh',
    license: 'CC BY-SA 4.0',
    url: 'https://commons.wikimedia.org/wiki/File:Trekking_trail_of_Netravati_peak_from_the_summit_(Zoomed_in).jpg',
  },
];

/**
 * 시안의 카드 여섯 장(앞쪽) + 분류 칩 숫자(모임 4·대회 2·중고 3·과외 3)에 맞춰 더한 여섯 장.
 * 시안 날짜(12월 5일 금요일, 12월 7일 일요일)는 2026년 요일과 맞지 않아 가장 가까운 금요일·일요일로 옮겼다.
 */
const ITEMS: PlazaItem[] = [
  {
    type: 'gathering',
    kind: 'meetup',
    id: 'g-night-run',
    title: '금요 나이트런 크루',
    photo: { source: PHOTO.run, alt: '저녁 아스팔트 위를 달리는 러너의 다리', focus: { x: 45, y: 62 } },
    startsAt: '2026-12-04T20:00',
    place: '반포한강공원',
    detail: '6분대 페이스로 7km 천천히',
    why: { icon: 'spark', text: '오늘 뛴 5km와 페이스가 비슷해요' },
    people: [
      { name: '민지', stat: 'social', role: '크루장' },
      { name: '현우', stat: 'intellect' },
      { name: '소라', stat: 'emotion' },
    ],
    total: 12,
    peopleNoun: '함께 달리는 사람',
    gains: [
      { label: '사교 +2', stat: 'social' },
      { label: '러닝 +60', stat: 'health' },
    ],
    action: { label: '같이 달리기', tone: 'ink' },
    quip: '금요일 밤, 오늘 뛴 그 길!',
  },
  {
    type: 'race',
    kind: 'race',
    id: 'r-spring-10k',
    title: '2027 한강 새봄 10K',
    date: '2027-03-21',
    meta: '여의도 출발, 오전 8시',
    closesOn: '2026-12-20',
    party: [
      { name: '재민', stat: 'recovery' },
      { name: '하늘', stat: 'luck' },
      { name: '유나', stat: 'will' },
    ],
    quip: '3월이면 넉넉해, 천천히 가자',
  },
  {
    type: 'listing',
    kind: 'used',
    id: 'u-guitar',
    title: '입문용 통기타와 케이스',
    photo: { source: PHOTO.guitars, alt: '안락의자에 기대 놓인 통기타 두 대', focus: { x: 50, y: 55 } },
    price: 120000,
    who: { name: '지호', stat: 'luck', label: '망원동 지호 님' },
    quip: '케이스까지 있네, 딱이다!',
  },
  {
    type: 'listing',
    kind: 'lesson',
    id: 'l-guitar',
    title: '통기타 1:1 첫 수업',
    photo: { source: PHOTO.frets, alt: '기타 줄을 짚는 손', focus: { x: 62, y: 40 } },
    price: 35000,
    who: { name: '하은', stat: 'emotion', label: '합정 하은 선생님' },
    quip: 'F코드, 같이 잡아 보자!',
  },
  {
    type: 'gathering',
    kind: 'meetup',
    id: 'g-trail-walk',
    title: '주말 둘레길 천천히 걷기',
    photo: { source: PHOTO.hikers, alt: '능선을 따라 걷는 사람들' },
    startsAt: '2026-12-06T09:00',
    place: '북한산 둘레길',
    why: { icon: 'leaf', text: '많이 달린 주에는 걷기로 쉬어 가요' },
    people: [
      { name: '은비', stat: 'recovery', role: '길잡이' },
      { name: '태오', stat: 'social' },
    ],
    total: 8,
    peopleNoun: '함께 걷는 사람',
    gains: [
      { label: '회복 +2', stat: 'recovery' },
      { label: '사교 +1', stat: 'social' },
    ],
    action: { label: '같이 걷기', tone: 'line' },
    quip: '주말엔 느긋하게 걷자',
  },
  {
    type: 'gathering',
    kind: 'meetup',
    id: 'g-guitar-jam',
    title: '통기타 왕초보 합주',
    startsAt: '2026-12-10T19:30',
    place: '합정 연습실',
    detail: '코드 네 개로 한 곡 끝까지',
    why: { icon: 'spark', text: '이번 주 통기타 연습과 이어져요' },
    people: [
      { name: '다온', stat: 'emotion', role: '모임장' },
      { name: '서진', stat: 'will' },
    ],
    total: 6,
    peopleNoun: '함께 연주하는 사람',
    gains: [
      { label: '감성 +2', stat: 'emotion' },
      { label: '통기타 +40', stat: 'emotion' },
    ],
    action: { label: '같이 연주하기', tone: 'line' },
    quip: '코드 네 개면 한 곡 돼!',
  },
  {
    type: 'listing',
    kind: 'used',
    id: 'u-run-vest',
    title: '야간 러닝 조끼 M',
    price: 25000,
    who: { name: '서윤', stat: 'social', label: '연남동 서윤 님' },
    quip: '밤에 뛸 때 잘 보이겠다',
  },
  {
    type: 'listing',
    kind: 'lesson',
    id: 'l-run-form',
    title: '러닝 자세 1:1 코칭',
    price: 40000,
    who: { name: '도현', stat: 'health', label: '상암 도현 코치' },
    quip: '발 딛는 법부터 천천히',
  },
  {
    type: 'race',
    kind: 'race',
    id: 'r-music-stage',
    title: '마포 생활음악 경연 통기타 부문',
    date: '2027-02-27',
    meta: '마포아트센터, 오후 2시',
    closesOn: '2027-01-10',
    party: [],
    quip: '무대도 모험이지!',
  },
  {
    type: 'listing',
    kind: 'used',
    id: 'u-capo-tuner',
    title: '카포와 클립 튜너',
    price: 15000,
    who: { name: '유진', stat: 'intellect', label: '서교동 유진 님' },
    quip: '튜너 있으면 금방 맞춰',
  },
  {
    type: 'listing',
    kind: 'lesson',
    id: 'l-fingerstyle',
    title: '핑거스타일 입문 4회',
    price: 120000,
    who: { name: '민호', stat: 'will', label: '망원 민호 선생님' },
    quip: '손가락이 먼저 기억할 거야',
  },
  {
    type: 'gathering',
    kind: 'meetup',
    id: 'g-sunday-walkrun',
    title: '일요일 아침 걷뛰 5km',
    startsAt: '2026-12-13T08:00',
    place: '망원한강공원',
    detail: '걷다 뛰다, 숨차면 걸어요',
    why: { icon: 'leaf', text: '쉬엄쉬엄 이어 가기 좋아요' },
    people: [
      { name: '지안', stat: 'luck', role: '길잡이' },
      { name: '하린', stat: 'recovery' },
      { name: '우진', stat: 'intellect' },
    ],
    total: 5,
    peopleNoun: '함께 걷뛰는 사람',
    gains: [
      { label: '체력 +1', stat: 'health' },
      { label: '러닝 +30', stat: 'health' },
    ],
    action: { label: '같이 걷뛰기', tone: 'line' },
    quip: '숨차면 걸어도 돼',
  },
];

const AD: PlazaAd = {
  id: 'ad-winter-gloves',
  advertiser: '바람결 스포츠',
  brandMark: '바람결',
  title: '겨울 러닝 장갑 기획전',
  meta: '첫 구매 15% 할인, 12월 15일까지',
  why: '러닝 기록이 있어서 보여요',
  whyDetail: '러닝 기록이 있어서 러닝 용품 광고를 골랐어요. 광고를 누르거나 사지 않아도 경험치와 능력치는 그대로예요.',
  cta: '보러 가기',
};

export const PLAZA_FEED: PlazaFeed = {
  area: '마포구 근처',
  areaName: '마포구',
  skillIds: ['running', 'guitar'],
  items: ITEMS,
  ad: AD,
};

/** 목업 불러오기 — API가 생기면 서버 호출로 바꾼다 */
export function loadPlazaFeed(): Promise<PlazaFeed> {
  return new Promise((resolve) => setTimeout(() => resolve(PLAZA_FEED), 700));
}

/** 목록 상태 (시안 ?view=) */
export type PlazaView = 'full' | 'loading' | 'empty' | 'error';

export const PLAZA_VIEWS: readonly PlazaView[] = ['full', 'loading', 'empty', 'error'];

/** 목록 상태마다 윤슬이 하는 말 (full은 모습마다 다르다 → plazaOpeningLine) */
export const PLAZA_VIEW_LINE: Record<Exclude<PlazaView, 'full'>, string> = {
  loading: '광장 한 바퀴 도는 중',
  empty: '오늘은 조용하네. 쉬자',
  error: '길이 막혔어. 다시 가 볼까?',
};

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
export function plazaOpeningLine(mood: HeroMood, heroMood: HeroMoodResult): string {
  if (mood === 'recover' && heroMood.mood === 'recover') {
    for (const record of heroMood.evidence) {
      const text = record.rawText ?? '';
      const km = text.match(/(\d+(?:\.\d+)?)\s*(?:km|킬로)/i)?.[1];
      if (km && /뛰|뛴|달리|달린|러닝|조깅/.test(text)) return `${km}km 뛴 김에 구경 가자!`;
    }
  }
  return OPENING[mood];
}

/** "러닝 Lv8, 통기타 Lv3 기록에 맞춰 골랐어요" */
export function plazaBasisLine(skillIds: string[]): string | null {
  const skills = skillIds
    .map((id) => SKILLS.find((s) => s.id === id))
    .filter((s): s is (typeof SKILLS)[number] => !!s);
  if (skills.length === 0) return null;
  return `${skills.map((s) => `${s.name} Lv${s.level}`).join(', ')} 기록에 맞춰 골랐어요`;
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

/** 대회 날짜 칸: "3.21" + "일요일" */
export function raceDateParts(iso: string): { figure: string; weekday: string } {
  const d = localDate(iso);
  return { figure: `${d.getMonth() + 1}.${d.getDate()}`, weekday: `${WEEKDAYS[d.getDay()]}요일` };
}

/** 오늘(yyyy-mm-dd)부터 그날까지 남은 날 */
export function daysUntil(iso: string, today: string): number {
  return Math.round((localDate(iso).getTime() - localDate(today).getTime()) / 86_400_000);
}

/** "120,000" (Hermes의 Intl 지원에 기대지 않는다) */
export function formatWon(price: number): string {
  return String(Math.round(price)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
