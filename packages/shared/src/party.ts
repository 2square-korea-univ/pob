/**
 * 파티 그림의 열쇠와 이름 — 응원 셋과 좋은 소식 넷. 그림은 앱 src/theme/packs/party.ts, 화면은 POB-40.
 * 응원은 그림만 건넨다. 경험치·능력치·재화·전리품은 달라지지 않는다.
 */
import type { ThemeId } from './themes/types';

export const CHEER_KINDS = ['flag', 'cup', 'blanket'] as const;
export type CheerKind = (typeof CHEER_KINDS)[number];

export const PARTY_NEWS = ['quest', 'title', 'skill', 'level'] as const;
export type PartyNews = (typeof PARTY_NEWS)[number];

/** 응원 그림 이름 — 단추 셋이 한 줄에 놓이게 짧게 */
export const CHEER_NAMES: Readonly<Record<ThemeId, Record<CheerKind, string>>> = {
  normal: { flag: '깃발', cup: '한 잔', blanket: '담요' },
  hunter: { flag: '응원 깃발', cup: '커피 한 잔', blanket: '포근한 담요' },
  murim: { flag: '격려 깃발', cup: '찻잔', blanket: '비단 이불' },
};

/** 좋은 소식 이름. 숙련도는 앞에 취미 이름을 붙인다 ("러닝 스킬 업") */
export const PARTY_NEWS_NAMES: Readonly<Record<ThemeId, Record<PartyNews, string>>> = {
  normal: { quest: '의뢰 완수', title: '새 칭호', skill: '레벨 업', level: '레벨 업' },
  hunter: { quest: '퀘스트 클리어', title: '새 칭호', skill: '스킬 업', level: '레벨 업' },
  murim: { quest: '과제 완수', title: '새 별호', skill: '수련 레벨 업', level: '레벨 업' },
};
