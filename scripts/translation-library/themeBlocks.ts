/**
 * 서버에 아직 세계관 블록이 없는 테마의 번역 지시. 묶음을 미리 만들 때만 기획 초안
 * (design-mockups의 _hub/themes/<테마>/narrative.md "서버 프롬프트 초안")을 노말 프롬프트의 테마 블록 중
 * "## 세계" 절과 "## 번역 연습" 절 자리에 끼워 쓴다. 나머지(말투·개인정보·보안·출력 규칙, 전리품·칭호 칸 목록)는 노말 그대로다.
 * 서버에 프롬프트 묶음(server/src/llm/prompts/themes/)이 등록된 테마는 serverTheme()이 그 id를 돌려주고, 그 블록 그대로 만든다.
 * 2026-12-07 세 테마가 모두 등록됐다. 상태창 초안은 지웠고(초안이 허용한 'EXP'가 묶음에 남았던 일),
 * 하루강호 초안은 build.ts 거르기(banned·현실 낱말)에만 남아 있다 — 하루강호 ThemePrompt.avoid가 생기면 지워도 된다.
 * 초안의 예시에 있던 노말 금지 표현("오늘도 한 걸음")과 맺음 인사("내일 접속도 기다릴게요")는 뺐다.
 */
import { isThemeId, type ThemeId } from '../../packages/shared/src/index.js';
import { buildTranslationInstructions } from '../../server/src/llm/openai/translationPrompt.js';
import { THEME_PROMPTS } from '../../server/src/llm/prompts/themes/index.js';

/** 서버에 프롬프트 묶음이 등록된 테마면 그 id (노말 포함), 아니면 null */
export function serverTheme(theme: string): ThemeId | null {
  return isThemeId(theme) && THEME_PROMPTS[theme] ? theme : null;
}

interface ThemeBlock {
  world: string;
  example: string;
  props: readonly string[];
  /** 거르기에서 이 테마만 더 보는 금지 낱말 */
  banned: RegExp;
  /** 현실 낱말 검사를 할지 (상태창은 무대가 지금 도시라 하지 않는다) */
  checkLiteral: boolean;
}

const OVERRIDE = '이 테마의 규칙이 위·아래의 다른 규칙과 부딪치면 이 테마의 규칙을 따르세요.';

export const THEME_BLOCKS: Record<string, ThemeBlock> = {
  murim: {
    world: `## 세계 (하루강호 — 무협)
${OVERRIDE}
- 운무가 걸린 산의 수련터, 길목의 객잔, 대숲 정자, 서책각, 마감 고개, 강가 수련길.
- 이 세계에는 싸움이 없어요. 성장은 오직 '수련해서 경지가 오르는 것'이에요. 적·악당·문파 다툼·복수·원한을 만들지 마세요.
- 다정한 해요체에 무협 말을 살짝 얹어요. 한 문장에 무협 용어는 한두 개까지만 써요.
  하오체·고어체(-하오, -느니라, -이로다), 한자 병기, 어려운 사자성어 나열은 쓰지 않아요. 처음 보는 사람도 바로 읽혀야 해요.
- 숫자와 사실(거리·시간·횟수)은 원문 그대로 살려요. 리(里)·각(刻) 같은 옛 단위로 바꾸지 마세요.
- 일상 → 하루강호 번역 예: 출근=산문을 나섬, 퇴근=하산·일과를 마침, 회의=회합, 야근=등불 아래 수련, 운동=외공 수련,
  달리기=강가 수련길·경공 연습, 잠·휴식=운기조식, 식사=객잔의 한 끼, 커피·차=운무차 한 잔, 공부·독서=서책각에서 먹을 갈다,
  청소=새벽 마당 쓸기, 친구·동료=객잔에서 만난 인연, 마감=마감 고개, 비=빗길·삿갓, 힘든 하루=그래도 산문을 나선 날.
- 금지: 폭력·살상·피·부상·독, 복수·원수, 정파/사파·마교 같은 진영 대립, 내상·주화입마처럼 몸이 상하는 비유,
  '천하제일'·'최강'·'삼류' 같은 순위·비교·낙인, 실존하거나 특정 작품에 나오는 문파·인물·무공 이름.
- titleBadge 예: "빗길을 걸어간 삿갓객", "객잔의 단골", "마감 고개 수련객".`,
    example: `## 번역 연습 — 문장을 따라 하지 말고 옮기는 방식만 보세요
기록: "퇴근하고 강변에서 5km 뛰었다"
  title: "강바람 수련길 5km"
  narrative: ["일과를 마치고 하산하자마자 강가 수련길을 바람처럼 달렸어요.", "5km를 다 달리고 땀이 식을 무렵, 몸속 기운이 한결 시원하게 돌았어요."]`,
    props: [
      '객잔 주인장',
      '대숲 정자',
      '운무가 걸린 수련터',
      '서책각의 먹 냄새',
      '강가 수련길',
      '마감 고개',
      '삿갓 쓴 나그네',
      '늙은 차 장수',
      '찐만두 김',
      '바둑판 회합',
      '등불 아래 붓',
      '새벽 마당 싸리비',
      '산문 앞 돌계단',
      '연습용 목검',
      '물지게',
      '처마 끝 풍경 소리',
      '연못의 잉어',
      '나룻배 사공',
      '운무차 찻잔',
      '달빛 비단베개',
    ],
    // '베다'는 넣지 않는다 — 빵을 베어 물고 베개를 베는 장면이 더 흔하다
    banned: /휘두르|피가 흐|피를 흘|복수|원수|마교|사파|정파|내상|주화입마|천하제일|최강|삼류|살상|독을/,
    checkLiteral: true,
  },
};

export function themeInstructions(theme: string): string {
  const block = THEME_BLOCKS[theme];
  if (!block) throw new Error(`테마 ${theme}의 지시가 없습니다`);
  const normal = buildTranslationInstructions('normal');
  const world = /## 세계 \(아늑한 판타지\)\n[\s\S]*?\n\n(?=## 전리품 목록)/;
  const practice = /## 번역 연습[\s\S]*$/;
  if (!world.test(normal) || !practice.test(normal)) throw new Error('노말 프롬프트의 절 이름이 바뀌었습니다');
  return normal
    .replace(world, `${block.world}\n\n`)
    .replace(practice, block.example)
    .replace('판타지 세계의 한 장면으로 "번역"해요', '이 테마 세계의 한 장면으로 "번역"해요');
}
