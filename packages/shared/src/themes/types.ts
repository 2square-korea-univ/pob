import type { MoodTone } from '../adventureEngine';
import type { PouchItem } from '../firstReward';
import type { HeroMood } from '../heroMood';
import type { QuestSignal, QuestSlot } from '../quests';
import type { StatKey } from '../types';
import type {
  ActivityId,
  ActorActivity,
  CurrencyKey,
  LootId,
  PlaceActivity,
  TitleSlot,
} from './slots';

/**
 * 테마 묶음의 글 조각 (서버·앱 공용). 그림은 앱의 ThemeLook(src/theme/packs/types.ts),
 * 서버 서사 프롬프트는 ThemePrompt(server/src/llm/prompts/themes/types.ts)다.
 *
 * 테마가 바꾸는 것은 이름과 말투뿐이다. 경험치·레벨·능력치 숫자·전리품 칸·칭호 칸·재화 숫자,
 * 모습 이름·돌아오는 길, 그리고 "XP"·"Lv" 단위는 모든 테마가 같다.
 * 모든 칸이 Record라서 하나라도 빠지면 타입 검사에서 걸린다.
 */

/** 새 테마는 여기에 한 줄. 소소동네(cozy)는 2026-12-07 결정으로 넣지 않는다 */
export const THEME_IDS = ['normal', 'hunter', 'murim'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME_ID: ThemeId = 'normal';

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);
}

export interface ThemePlace {
  /** 제목의 무대 ("비의 성채") */
  name: string;
  /** 무대 뒤 동사 ("통과한") — 제목은 `${name}을/를 ${verb} ${주인공}` */
  verb: string;
}

export interface ThemeText {
  id: ThemeId;
  /** 테마 고르기 화면의 이름 */
  name: string;
  /** 테마 고르기 카드의 한 줄 소개 */
  blurb: string;
  /** 화면 말. 문장 안에 끼워 쓰므로 조사는 화면이 받침을 보고 붙인다 */
  words: {
    /** '전리품' — "최근 전리품", "모은 전리품" */
    loot: string;
    /** '칭호' — "모은 칭호", "새 칭호", "대표 칭호" */
    title: string;
    /** '가방' — 가방 시트 제목, "가방 열기" */
    bag: string;
    /** '숙련도' — 캐릭터 숙련도 표 제목, 기록 결과 "러닝 숙련도 Lv 3". 취미 이름은 모든 테마가 같다 (GAME_SYSTEM 21절) */
    skill: string;
    /** 재화 이름 ('별가루', '기억석') */
    currency: Record<CurrencyKey, string>;
    /**
     * 직업 이름 ("Lv 12 탐험가"). 레벨 구간마다 다르게 할 수 있다.
     * fromLevel 오름차순으로 쓰고, 레벨 이하인 것 중 마지막 것을 쓴다. 첫 줄은 fromLevel 1.
     */
    className: readonly { fromLevel: number; name: string }[];
  };
  /** 능력치 이름. 3자 이하 (칩·카드에 들어가야 한다) */
  stats: Record<StatKey, string>;
  /**
   * 전리품 변형 51종의 이름(11자 이하)·설명·한 줄 이야기 (docs/GAME_SYSTEM.md 5절).
   * 열쇠가 칸 id인 것은 그 칸의 첫 ★1이자 AI에게 보여 주는 칸 이름이다. 같은 변형이라도 테마마다 물건이 다르다
   */
  loot: Record<LootId, { name: string; description: string; flavorText: string }>;
  /** 칭호 칸 문구. 12자 이하 */
  titles: Record<TitleSlot, string>;
  /**
   * 첫 레벨업 선물 셋의 이름(12자 이하)·한 줄 설명(24자 이하) — 아공간 주머니·겨울 코트·경험치 버프권 (docs/GAME_SYSTEM.md 24절).
   * 숫자(1.5배·7일)는 적지 않는다 — 화면이 XP_BOOST_MULTIPLIER·XP_BOOST_DAYS로 붙인다
   */
  keepsakes: Record<PouchItem, { name: string; description: string }>;
  /**
   * 모습 큰 한 줄·누르면 하는 인사·그림 대체 텍스트. 모습 이름·돌아오는 길·움직임은 고정이라 여기 없다.
   * 한 줄은 장면(바깥·안 × 아침·낮·저녁·밤) 위에 뜨므로 장소와 때를 말하지 않는다 (GAME_SYSTEM 17절)
   */
  mood: Record<HeroMood, { line: string; hi: string; alt: string }>;
  /** 눈을 뜨고 쉬는 겨울옷 캐릭터가 rest에서 쓰는 한 줄과 인사. mood.rest는 잠든 그림에 맞춘 말(담요, 잠꼬대)이다 */
  restAwake: { line: string; hi: string };
  /**
   * 퀘스트 (GAME_SYSTEM 19절). 결 이름·까닭 한 줄·숫자는 모든 테마가 같고, 부르는 말과 칸 글만 테마다.
   * 한 줄(line)은 현실에서 무엇을 하면 되는지 알아보게 쓴다 — 퀘스트는 권유라 "꼭"·"실패" 같은 말은 쓰지 않는다
   */
  /**
   * 퀘스트 화면 말 전부 (docs/GAME_SYSTEM.md 19절). 퀘스트 글은 이 묶음 한곳에만 있다 — 문구를 바꿀 때는 여기만 고친다.
   * 말투는 세계 안의 짧은 말(노말 길드 게시판·상태창 시스템 창·하루강호 수련 과제)이고 "~해 봐요" 같은 풀어쓰기를 쓰지 않는다.
   * 끼워 넣는 자리는 {n}·{when}·{basis}·{skill}·{level} (fillQuestText).
   */
  quests: {
    /** 퀘스트를 부르는 말 ('의뢰') — 오늘 탭 알약 */
    word: string;
    /** 시트 제목 ('이번 주 의뢰') */
    board: string;
    /** 달성 칩 ('의뢰 완수') */
    done: string;
    /** 시트 첫머리 한 줄 ('기록 한 줄이면 완수 · 한 주마다 새 의뢰') */
    intro: string;
    /**
     * 칸마다 이름(12자 이하)·짧은 이름(3자 이하, 이번 주 저녁 칸 아래)·한 줄(32자 이하).
     * 한 줄은 현실 행동 설명이라 기본으로 접어 두고 hint 단추로 펼친다 (docs/GAME_SYSTEM.md 19절 "행동 설명은 접어 둔다")
     */
    slots: Record<QuestSlot, { name: string; short: string; line: string }>;
    /** 행동 설명 펼치기 단추 — 접혀 있을 때(show)·펼쳤을 때(hide). 10자 이하, 시키는 말이 아니라 묻거나 권하는 말 */
    hint: { show: string; hide: string };
    /**
     * 까닭 꼬리표 (종이 위 작은 도장) — 결마다 한 줄, 12자 이하. 무엇을 하라고 시키지 않고 해 온 일과 이 길의 뜻만 말한다.
     * continue·widen은 {basis}(바탕 말), widenSkill은 {skill}·{level}(숙련도에서 고른 넓히기), widenSkillName은 레벨을 모를 때
     */
    reasons: { continue: string; care: string; widen: string; widenSkill: string; widenSkillName: string; easy: string };
    /** 까닭의 바탕 말 — 해 온 일을 이 세계 말로 ('단련', '서고') */
    basis: Record<QuestSignal, string>;
    /** 종이 이름표 — 상태창 창 띠의 '[주간 퀘스트]'처럼 종이 위에 붙는 말 */
    paper: string;
    /** 보상 줄 이름 ('보수') */
    reward: string;
    /** 계획에 넣은 퀘스트의 도장 ('{when} 출발' → '목 19시 출발') */
    planned: string;
    /** 다른 걸로 바꾸기 단추 ('다른 의뢰') */
    swap: string;
    /** 숨기기 단추 ('내려 두기') */
    hide: string;
    /** 숨긴 뒤 몇 초 뜨는 되돌리기 알림에서 퀘스트 이름 뒤에 붙는 말 ('내려 둠'). 8자 이하 */
    hidden: string;
    /** 그 알림의 단추 ('되돌리기') — 누르면 그날 숨긴 퀘스트가 그대로 돌아온다. 6자 이하 */
    undo: string;
    /** 오늘 바꾸기를 이미 썼을 때 ('교체는 하루 한 번 · 내일 다시') */
    swapUsed: string;
    /** 서버에 닿지 못해 마지막 판을 보여 줄 때 */
    stale: string;
    /** 판이 비었을 때 ('빈 자리 · 내일 새 의뢰') */
    empty: string;
    /** 캐릭터 화면 카드 — 제목, 머리 오른쪽 한마디, 오늘 끝낸 것이 있을 때 ('오늘 {n}건 완수') */
    now: { title: string; meta: string; doneMeta: string };
  };
  /**
   * 광장 말 (PRODUCT_SPEC 6.4). 광장은 현실 모임·거래로 잇는 자리라 글 대부분이 테마와 무관하고, 테마마다 고를 수 있는 것만 둔다.
   * 말투는 퀘스트처럼 세계 안의 짧은 말이다 — "~있어요"·"~해 주세요" 같은 풀어쓰기를 쓰지 않는다 (2026-12-10 오너 결정).
   */
  plaza: {
    /**
     * 광장에서 너무 빨리 누를 때 — 글 올리기·사진·연락·신고·차단의 분당 제한(서버 429 rate_limited).
     * 기록 쓰기의 "모험이 너무 빨라요!" 대신. 20자 이하
     */
    tooFast: string;
  };
  /** 오프라인·mock 서사 문장표. 어느 활동이 잡히는지, 무엇을 주는지는 엔진에 고정이다 */
  engine: {
    /** 활동의 무대 (제목 앞머리) */
    places: Record<PlaceActivity, ThemePlace>;
    /** 활동의 주인공 (제목 끝) */
    actors: Record<ActorActivity, string>;
    /** 활동마다 서사 한 줄 */
    narratives: Record<ActivityId, string>;
    /**
     * 잠·쉼 기록의 첫 문장 — 원문에 잠·쉼 낱말이 있으면 서사가 이 한 줄로 시작한다(출퇴근처럼 표에서 앞선 활동 줄이
     * 첫 문장이 되지 않게). sleep은 잔 날("12시간 잤다"·"낮잠"), rest는 쉰 날("푹 쉬었다"·"누워 있었다").
     * 때를 못 박지 않는다(낮잠·늦잠도 있다). 지침 칩만으로 잡힌 쉼에는 쓰지 않는다
     */
    restOpenings: { sleep: string; rest: string };
    /** 회의 + 운동이 함께 잡힌 날, 두 줄 대신 쓰는 한 줄 */
    meetingAndWorkout: string;
    /** 활동이 하나도 잡히지 않은 날의 서사 한 줄 */
    emptyDay: string;
    /**
     * 한 일이 없는 기록("일 해야 되는데 너무 귀찮다", isUndoneRecord)의 서사 한 줄 — 해낸 일로 읽지 않고
     * 머뭇거린 하루도 남길 만하다고 말한다. 맺음은 closings.calm
     */
    undoneDay: string;
    /** 앞으로 할 일·가는 중만 적은 기록("스쿼시 치러 갑니다")의 서사 한 줄 — 다녀온 일로 쓰지 않는다. 맺음은 closings.calm */
    planDay: string;
    /** 생각·마음만 적은 기록(결정기가 정한 종류)의 서사 한 줄 — 맺음은 closings.calm */
    thoughtDay: string;
    /** 무대가 잡히지 않은 날의 무대 셋. 순서가 장면 분위기(새벽·밤·노을)와 짝이라 정확히 셋 */
    defaultPlaces: readonly [ThemePlace, ThemePlace, ThemePlace];
    /** 주인공이 잡히지 않은 날의 주인공 */
    defaultActor: string;
    /** 기분에 따른 마무리 한 줄 */
    closings: Record<MoodTone, string>;
    /** 출퇴근·운동한 날(밝거나 뿌듯하지 않을 때)의 마무리 */
    effortClosing: string;
    /** 서사 맨 끝 인사 */
    signOff: string;
  };
}
