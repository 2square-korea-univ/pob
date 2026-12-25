/**
 * 씨앗 기록 만들기 — 사람들이 자주 쓸 법한 한국어 일상 기록. 실제 OpenAI 호출(과금, 몇십 센트)이다.
 *
 *   server/node_modules/.bin/tsx scripts/translation-library/seeds.ts --work <작업 폴더> [--model gpt-6.1-terra] [--per 30] [--cap 26]
 *
 * 분류마다 한 번 불러 기록 후보를 받고, 겹치는 것과 개인정보처럼 보이는 것(이름·회사·학교·주소·전화·금액)을 걸러
 * <작업 폴더>/seeds.json에 쓴다. 분류별 응답 원본은 <작업 폴더>/seed-raw/에 남겨 다시 부르지 않는다.
 * 병원·약 같은 의료 낱말은 남긴다 — 아픈 날 기록도 묶음에 있어야 하고, 번역이 그 낱말을 옮기면 거르기에서 빠진다.
 */
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

import { findPrivacyMatches } from '../../packages/shared/src/index.js';
import { OpenAiResponsesClient } from '../../server/src/llm/openai/client.js';
import { apiKey, arg, readJson, type Seed, usd, workDir, writeJson } from './common.js';

const MODEL = arg('model') ?? 'gpt-6.1-terra';
const PER = Number(arg('per') ?? 30);
/** 분류마다 남길 씨앗 수 상한. 넘으면 서로 가장 덜 닮은 것부터 남긴다 */
const CAP = Number(arg('cap') ?? Infinity);

/** 분류와 그 안에서 고르게 섞을 일들. 운동은 종류별로 나눈다 */
const CATEGORIES: { name: string; hint: string }[] = [
  { name: '출근·통근', hint: '아침 출근길, 만원 지하철·버스, 지각할 뻔함, 환승, 졸면서 감, 자전거·걸어서 출근' },
  { name: '퇴근', hint: '퇴근길, 칼퇴, 퇴근하고 바로 뻗음, 퇴근길 노을, 막차' },
  { name: '야근·마감', hint: '야근, 마감 직전, 밤샘, 주말 출근, 일이 몰림, 끝나고 허탈' },
  { name: '회의·발표·보고', hint: '긴 회의, 발표 떨림, 보고서 고치기, 상사 피드백, 회의 중 졸음' },
  { name: '일·직장 일상', hint: '메일 폭탄, 실수 수습, 칭찬 들음, 새 업무, 이직 고민, 동료와 점심, 재택근무' },
  { name: '알바·자영업', hint: '알바 마감, 손님 응대, 가게 정리, 진상 손님 버팀, 첫 출근 알바' },
  { name: '러닝·걷기', hint: '러닝 몇 km, 아침 조깅, 산책, 만보 걷기, 계단 오르기, 비 와서 못 뜀' },
  { name: '헬스·근력', hint: '헬스장, 하체 운동, 스쿼트, PT, 근육통, 운동 가기 싫었는데 감' },
  { name: '요가·필라테스·홈트', hint: '요가, 필라테스, 홈트 영상, 스트레칭, 플랭크' },
  { name: '수영·자전거·등산·구기', hint: '수영 강습, 자전거 타기, 등산, 배드민턴, 축구, 클라이밍, 테니스' },
  { name: '집밥·요리', hint: '김치찌개 끓임, 요리 실패, 반찬 만들기, 라면, 도시락 싸기, 냉장고 털기' },
  { name: '외식·배달·야식', hint: '맛집 웨이팅, 배달 시킴, 야식 참음, 혼밥, 떡볶이, 치킨' },
  { name: '카페·커피·간식', hint: '커피 세 잔, 카페에서 작업, 디카페인, 빵 사 먹음, 달달한 거' },
  { name: '시험·자격증 공부', hint: '기출 문제, 시험 끝남, 벼락치기, 공부 몇 시간, 오답노트, 성적 나옴' },
  { name: '독서·강의·외국어', hint: '책 몇 쪽, 온라인 강의, 영어 단어, 일본어 공부, 도서관' },
  { name: '학교·과제', hint: '과제 제출, 조별 과제, 수업 듣기, 기숙사, 학식, 방학' },
  { name: '청소·정리', hint: '방 청소, 옷장 정리, 냉장고 정리, 화장실 청소, 버릴 것 버리기, 분리수거' },
  { name: '빨래·설거지·집안일', hint: '빨래 개기, 설거지 산더미, 이불 빨래, 장 보기, 쓰레기 버리기' },
  { name: '친구', hint: '친구 만남, 오랜만에 통화, 수다, 생일 축하, 약속 취소, 단톡방' },
  { name: '가족', hint: '엄마랑 통화, 부모님 댁, 형제와 다툼, 가족 저녁, 할머니 생신, 명절' },
  { name: '연애·데이트', hint: '데이트, 썸, 서운함, 기념일, 화해, 혼자인 저녁' },
  { name: '육아', hint: '아기 새벽에 깸, 분유·이유식, 어린이집 등원, 아이랑 놀이터, 재우기, 아이가 아픔' },
  { name: '반려동물', hint: '강아지 산책, 고양이가 깨움, 털 청소, 동물병원, 간식' },
  { name: '잠·늦잠·낮잠', hint: '늦잠, 낮잠이 길어짐, 일찍 잠, 꿀잠, 알람 못 들음, 열두 시간 잠' },
  { name: '못 잔 날', hint: '불면, 새벽까지 뒤척임, 악몽, 잠 설침, 밤새 폰' },
  { name: '아픔·병원', hint: '감기, 두통, 병원 감, 치과, 약 먹고 누움, 건강검진, 허리 아픔, 생리통' },
  { name: '쉼·집콕', hint: '하루 종일 누움, 아무것도 안 함, 넷플 정주행, 이불 밖은 위험, 쉬는 날' },
  { name: '취미·만들기', hint: '그림 그리기, 뜨개질, 기타 연습, 피아노, 레고, 화분 물 주기, 사진 찍기' },
  { name: '취미·게임·영상', hint: '게임 몇 판, 드라마, 영화관, 웹툰, 덕질, 콘서트' },
  { name: '글쓰기·기록', hint: '일기 씀, 블로그 글, 편지 씀, 계획 세움, 다이어리 꾸미기' },
  { name: '쇼핑·돈', hint: '장 보기, 충동구매, 택배 도착, 환불, 가계부, 세일, 무지출 챌린지' },
  { name: '이동·여행·나들이', hint: '여행 출발, 기차, 비행기 연착, 바다 보러 감, 길 잃음, 짐 싸기, 소풍' },
  { name: '날씨', hint: '갑자기 비, 소나기, 폭염, 눈 옴, 미세먼지, 바람 많이 붐, 첫눈' },
  { name: '실수·분실·소동', hint: '지갑 놓고 나옴, 우산 잃어버림, 폰 액정 깨짐, 커피 쏟음, 버스 놓침, 열쇠 찾기' },
  { name: '자기관리', hint: '다이어트, 물 2리터, 금주, 영양제, 피부 관리, 머리 자름, 아침 루틴' },
  { name: '취업·면접·이직', hint: '면접 봄, 서류 탈락, 자소서, 합격 소식, 포트폴리오, 이력서' },
  { name: '감정 한 줄', hint: '버텼다. / 울었다 / 행복했다 / 그냥 그런 날 / 뿌듯 / 허무 / 화남 / 설렘 처럼 한두 낱말이나 짧은 한 줄' },
  { name: '힘든 하루', hint: '되는 일이 없음, 지침, 울컥함, 혼남, 실패, 그래도 버팀, 무기력' },
  { name: '좋은 일', hint: '칭찬 받음, 작은 행운, 선물 받음, 목표 달성, 웃긴 일, 오랜만에 개운함' },
];

const INSTRUCTIONS = `한국 사람들이 하루 기록 앱에 실제로 남길 법한 짧은 일상 기록을 만들어요.
이 기록은 판타지 이야기로 바꿀 재료예요. 실제 사람들이 쓰는 그대로, 꾸밈없이.

## 만드는 법
- 1인칭 메모·일기 말투. "~했다", "~함", "~했음", "~했어", "~다ㅋㅋ", "ㅠㅠ", 반말 혼잣말을 고르게 섞어요. 존댓말은 드물게.
- 길이를 고르게 섞어요: 한두 낱말("버텼다.", "야근"), 한 문장(10~25자), 두세 문장(30~70자).
- 같은 일도 말투와 길이를 다르게 써요. 같은 문장 틀을 되풀이하지 마세요.
- 숫자(시간·거리·횟수·개수)는 셋 중 하나 정도에만 넣어요.
- 쓰는 사람을 섞어요: 직장인, 학생, 부모, 프리랜서, 자영업자, 취준생, 은퇴한 사람.
- 결과가 좋은 날, 망한 날, 애매한 날을 섞어요.

## 넣지 않는 것
- 사람 이름(다른 사람은 엄마·팀장님·친구·동기처럼 관계로만), 회사·학교·가게·브랜드·앱 이름, 동네·역·건물 이름,
  주소, 전화번호, 돈 액수, 병명·약 이름.
- 욕설, 혐오, 성적인 내용, 자해·위험한 내용.

## 출력
records 배열. 항목마다
- text: 기록 원문
- keywords: 기록에 나온 낱말 그대로 2~4개. 무슨 일이었는지 알아보게 하는 낱말 (예: "출근", "지하철", "지각").
  조사·어미는 떼고 낱말 줄기만.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['records'],
  properties: {
    records: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'keywords'],
        properties: {
          text: { type: 'string' },
          keywords: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
} as const;

interface RawCategory {
  category: string;
  costMicro: number | null;
  records: { text: string; keywords: string[] }[];
}

const WORK = workDir();
const RAW = path.join(WORK, 'seed-raw');
mkdirSync(RAW, { recursive: true });
const client = new OpenAiResponsesClient({ apiKey: apiKey(), log: (m) => console.warn(m) });

async function generate(index: number): Promise<RawCategory> {
  const { name, hint } = CATEGORIES[index];
  const file = path.join(RAW, `${String(index).padStart(2, '0')}.json`);
  if (existsSync(file)) return readJson<RawCategory>(file);
  const response = await client.create(
    {
      model: MODEL,
      instructions: INSTRUCTIONS,
      input: `분류: ${name}\n이 분류에서 고르게 섞을 일들: ${hint}\n\n이 분류의 기록 ${PER}개를 만들어 주세요.`,
      text: { format: { type: 'json_schema', name: 'seed_records', strict: true, schema: SCHEMA } },
      reasoning: { effort: 'none' },
      temperature: 1,
      max_output_tokens: 6_000,
      store: false,
    },
    120_000,
    () => true, // 사용자의 기록이 들어가지 않는 요청이다
  );
  const parsed = JSON.parse(response.text) as { records: RawCategory['records'] };
  const raw: RawCategory = { category: name, costMicro: response.costMicro, records: parsed.records };
  writeJson(file, raw);
  return raw;
}

const normalize = (s: string) => s.replace(/[\s.,!?~…ㅋㅎㅠㅜ'"]/g, '');

function bigrams(s: string): Set<string> {
  const t = normalize(s);
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let common = 0;
  for (const x of a) if (b.has(x)) common++;
  return (2 * common) / (a.size + b.size);
}

/** 개인정보처럼 보이는 것. 의료 낱말은 남긴다 (아픈 날 기록도 필요하다) */
const BLOCKED_KINDS = new Set(['phone', 'address', 'organization', 'name', 'financial']);

const results = await Promise.all(CATEGORIES.map((_, i) => generate(i)));
const spent = results.reduce((s, r) => s + (r.costMicro ?? 0), 0);

const seeds: Seed[] = [];
const kept: Set<string>[] = [];
const dropped = { duplicate: 0, privacy: 0, empty: 0 };
for (const raw of results) {
  for (const record of raw.records) {
    const text = record.text.trim();
    if (!text) {
      dropped.empty++;
      continue;
    }
    if (findPrivacyMatches(text).some((m) => BLOCKED_KINDS.has(m.kind))) {
      dropped.privacy++;
      continue;
    }
    const grams = bigrams(text);
    // 한두 낱말 기록은 글자가 적어 겹침 점수가 쉽게 높다 — 그때는 정확히 같을 때만 뺀다
    const threshold = normalize(text).length <= 6 ? 1 : 0.8;
    if (kept.some((g) => dice(g, grams) >= threshold)) {
      dropped.duplicate++;
      continue;
    }
    kept.push(grams);
    seeds.push({
      id: `s${String(seeds.length + 1).padStart(4, '0')}`,
      category: raw.category,
      text,
      keywords: [...new Set(record.keywords.map((k) => k.trim()).filter((k) => k && text.includes(k)))],
    });
  }
}

/**
 * 분류마다 CAP개까지: 이미 고른 것과 가장 덜 닮은 기록을 하나씩 더한다 (같은 분류 안에서 말투·내용이 퍼지게).
 * id는 후보 때 것 그대로 둔다 — 이미 만든 번역(custom_id)이 같은 씨앗을 가리키게.
 */
function select(all: Seed[]): Seed[] {
  if (!Number.isFinite(CAP)) return all;
  const out: Seed[] = [];
  for (const category of CATEGORIES.map((c) => c.name)) {
    const pool = all.filter((s) => s.category === category);
    const picked: Seed[] = [];
    const grams = new Map(pool.map((s) => [s.id, bigrams(s.text)]));
    while (picked.length < CAP && picked.length < pool.length) {
      let best: Seed | null = null;
      let bestSim = Infinity;
      for (const s of pool) {
        if (picked.includes(s)) continue;
        const sim = Math.max(0, ...picked.map((p) => dice(grams.get(p.id)!, grams.get(s.id)!)));
        if (sim < bestSim) {
          best = s;
          bestSim = sim;
        }
      }
      picked.push(best!);
    }
    out.push(...picked);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

writeJson(path.join(WORK, 'seeds-all.json'), seeds);
const selected = select(seeds);
writeJson(path.join(WORK, 'seeds.json'), selected);
const total = results.reduce((s, r) => s + r.records.length, 0);
console.log(
  `후보 ${total}개 → 씨앗 후보 ${seeds.length}개 (겹침 ${dropped.duplicate}, 개인정보 ${dropped.privacy}, 빈 것 ${dropped.empty})` +
    ` → 고른 씨앗 ${selected.length}개 · ${MODEL} ${usd(spent, 4)}`,
);
