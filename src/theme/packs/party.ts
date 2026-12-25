/**
 * 파티 그림 (assets/party) — 응원 셋 × 테마, 좋은 소식 넷(모든 테마 같음). 이름은 packages/shared/src/party.ts.
 * 파티 화면(POB-40)이 이 파일을 부르기 전에는 앱에 실리지 않는다.
 * 초대 링크 미리보기 assets/party/invite.jpg(1200×630)는 웹 머리말(og:image)용이라 여기 없다.
 */
import type { ImageSourcePropType } from 'react-native';

import type { CheerKind, PartyNews, ThemeId } from '../../../packages/shared/src';

/** 받는 사람 테마로 그린다. 64칸 ×4, 64pt */
export const CHEER_ART: Readonly<Record<ThemeId, Record<CheerKind, ImageSourcePropType>>> = {
  normal: {
    flag: require('../../../assets/party/normal-flag.png'),
    cup: require('../../../assets/party/normal-cup.png'),
    blanket: require('../../../assets/party/normal-blanket.png'),
  },
  hunter: {
    flag: require('../../../assets/party/hunter-flag.png'),
    cup: require('../../../assets/party/hunter-cup.png'),
    blanket: require('../../../assets/party/hunter-blanket.png'),
  },
  murim: {
    flag: require('../../../assets/party/murim-flag.png'),
    cup: require('../../../assets/party/murim-cup.png'),
    blanket: require('../../../assets/party/murim-blanket.png'),
  },
};

/** 머리 위 작은 표시. 32칸 ×4, 32pt */
export const PARTY_NEWS_ART: Readonly<Record<PartyNews, ImageSourcePropType>> = {
  quest: require('../../../assets/party/news-quest.png'),
  title: require('../../../assets/party/news-title.png'),
  skill: require('../../../assets/party/news-skill.png'),
  level: require('../../../assets/party/news-level.png'),
};
