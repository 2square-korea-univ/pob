import { isTitleSlot, TITLE_SLOTS, toLootSlot } from '../../../packages/shared/src/index.js';
import { isLoopback, NoConsentError, type Recipients, staysHome } from '../ai/consent.js';
import { LOOT_KEYS, buildAdventureSystemPrompt, buildUserPrompt } from './prompts/adventureGenerationPrompt.js';
import {
  AdventureGenerationInput,
  AdventureGenerationOutput,
  AdventureGenerationProvider,
  adventureGenerationOutputSchema,
} from './provider.js';

/**
 * LocalAdventureProvider — 로컬 OpenAI 호환 서버(mlx-lm / llama.cpp / LM Studio 등) 프로바이더.
 *
 * 안전 규칙:
 * - 과금 없음. API 키 불필요, localhost의 자체 호스팅 모델만 호출한다.
 * - json_schema 강제는 서버 구현마다 지원이 제각각이라 믿지 않는다 —
 *   json_object + 프롬프트의 명시적 형식 지시 + 관대한 파싱 + zod 검증으로 대응한다.
 * - 실패 시 상위(FallbackProvider)에서 mock으로 폴백한다.
 */

/** 로컬 모델은 Claude의 구조화 출력(zodOutputFormat)이 없으므로 JSON 형식을 프롬프트로 명시한다 */
export const LOCAL_JSON_FORMAT_INSTRUCTIONS = `

## JSON 출력 형식 (반드시 아래 구조를 그대로 따르세요 — 다른 키 추가 금지)
{
  "title": "문자열 (모험 제목, 40자 이내)",
  "subtitle": "문자열 (부제)",
  "narrative": ["문장1", "문장2", "문장3"],
  "statDeltas": [{"key": "health|intellect|emotion|social|will|recovery|luck|fatigue 중 하나", "delta": 2, "tone": "positive|neutral|fatigue 중 하나"}],
  "xpGained": 120,
  "currencyGained": 150,
  "loot": [{"key": "${LOOT_KEYS.join('|')} 중 하나", "quantity": 1}],
  "titleSlot": "${TITLE_SLOTS.join('|')} 중 하나",
  "privacyWarnings": [{"type": "종류", "message": "부드러운 안내", "severity": "low|medium 중 하나"}],
  "shareCardText": "공유 카드용 요약 문자열",
  "heroTheme": "rain|sunset|forest|night|dawn 중 하나"
}
statDeltas의 delta는 1~5 정수만 쓰세요. 0이나 음수는 쓰지 말고, 올리지 않을 능력치는 항목을 빼세요.
민감정보가 없으면 privacyWarnings는 빈 배열 []로 두세요.
모든 문자열 값은 한국어(한글)와 기본 문장부호로만 작성하세요. 한자·일본어 가나·중국어 표현을 절대 섞지 마세요 (예: "夕暮れ", "的一部分" 금지).
JSON 객체 하나만 출력하세요. 마크다운 코드펜스, 설명, 사고 과정을 출력하지 마세요.`;

/**
 * 로컬 모델 응답에서 JSON 객체를 관대하게 추출한다.
 * Qwen류 thinking 모델의 <think>...</think>, 마크다운 코드펜스, 앞뒤 잡담을 허용한다.
 */
export function extractJsonObject(text: string): unknown {
  let cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  cleaned = cleaned.replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error('로컬 LLM 응답에서 JSON 객체를 찾지 못했습니다');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

// ── 관대한 정규화: 로컬 소형 모델은 enum을 자주 벗어난다 ─────────────
// 검증 실패로 모험 전체를 버리는 대신, 복구 가능한 이탈은 고치고 못 고치는 항목만 버린다.
// 최종 안전망은 여전히 zod 스키마 검증이다.

const TONE_SYNONYMS: Record<string, string> = {
  // shared 도메인 톤 이름(gain/gentle/effort)으로 답하는 경우까지 흡수
  gain: 'positive',
  gentle: 'neutral',
  effort: 'fatigue',
  긍정: 'positive',
  중립: 'neutral',
  피로: 'fatigue',
};

const STAT_KEYS = new Set([
  'health',
  'intellect',
  'emotion',
  'social',
  'will',
  'recovery',
  'luck',
  'fatigue',
]);
const HERO_THEMES = new Set(['rain', 'sunset', 'forest', 'night', 'dawn']);

function asEnum(value: unknown, allowed: Set<string>, synonyms: Record<string, string>, fallback?: string) {
  const s = String(value ?? '').trim().toLowerCase();
  if (allowed.has(s)) return s;
  if (synonyms[s]) return synonyms[s];
  return fallback;
}

function asNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

/** 로컬 모델 출력의 복구 가능한 이탈(enum 변형, 문자열 숫자)을 zod 검증 전에 고친다 */
export function normalizeLocalOutput(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null) return raw;
  const out = { ...(raw as Record<string, unknown>) };

  if (typeof out.narrative === 'string') out.narrative = [out.narrative];

  if (Array.isArray(out.statDeltas)) {
    out.statDeltas = out.statDeltas
      .filter((d) => d && typeof d === 'object')
      .map((d: Record<string, unknown>) => ({
        ...d,
        key: asEnum(d.key, STAT_KEYS, {}),
        delta: asNumber(d.delta, 1),
        tone: asEnum(d.tone, new Set(['positive', 'neutral', 'fatigue']), TONE_SYNONYMS, 'neutral'),
      }))
      // 스탯 키를 복구 못 한 항목만 버린다 (모험 전체를 버리지 않기 위해)
      .filter((d) => d.key !== undefined);
  }

  if (Array.isArray(out.loot)) {
    // 옛 key(wetCloak)·옛 id(wet-cloak)는 칸으로 고치고, 칸에 없는 것(지어낸 전리품)은 그 한 줄만 버린다
    out.loot = out.loot
      .filter((item) => item && typeof item === 'object')
      .map((item: Record<string, unknown>) => ({
        key: toLootSlot(String(item.key ?? '').trim()),
        quantity: asNumber(item.quantity, 1),
      }))
      .filter((item) => item.key !== null);
  }

  // 칭호 칸을 못 고르면(지어낸 칭호 문장 등) '오늘을 기록한' 칸
  const titleSlot = String(out.titleSlot ?? '').trim().toLowerCase();
  out.titleSlot = isTitleSlot(titleSlot) ? titleSlot : 'recorded';

  if (Array.isArray(out.privacyWarnings)) {
    out.privacyWarnings = out.privacyWarnings
      .filter((w) => w && typeof w === 'object')
      .map((w: Record<string, unknown>) => ({
        ...w,
        severity: asEnum(w.severity, new Set(['low', 'medium']), { high: 'medium' }, 'low'),
      }));
  }

  out.xpGained = asNumber(out.xpGained, 80);
  out.currencyGained = asNumber(out.currencyGained, 100);
  // 테마를 복구 못 하면 필드를 지워 서버의 inferHeroTheme 폴백에 맡긴다
  out.heroTheme = asEnum(out.heroTheme, HERO_THEMES, { 새벽: 'dawn', 밤: 'night', 비: 'rain', 노을: 'sunset', 숲: 'forest' });

  return out;
}

export interface LocalProviderOptions {
  /** OpenAI 호환 베이스 URL, 예: http://localhost:8766/v1 */
  baseUrl: string;
  /** 미지정 시 GET /models의 첫 항목을 자동 사용 */
  model?: string;
  timeoutMs?: number;
  /** 테스트 주입용 */
  fetchImpl?: typeof fetch;
}

export class LocalAdventureProvider implements AdventureGenerationProvider {
  readonly name = 'local' as const;
  readonly recipients: Recipients;
  private baseUrl: string;
  private model: string | null;
  private timeoutMs: number;
  private fetchImpl: typeof fetch;

  constructor(options: LocalProviderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    // 이 컴퓨터가 아니면 동의 글에 없는 곳이다
    this.recipients = isLoopback(this.baseUrl) ? [] : 'undisclosed';
    this.model = options.model || null;
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async resolveModel(): Promise<string> {
    if (this.model) return this.model;
    const res = await this.fetchImpl(`${this.baseUrl}/models`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      throw new Error(`로컬 LLM /models 조회 실패 (HTTP ${res.status})`);
    }
    const body = (await res.json()) as { data?: Array<{ id?: string }> };
    const id = body.data?.[0]?.id;
    if (!id) {
      throw new Error('로컬 LLM 서버에 로드된 모델이 없습니다');
    }
    this.model = id;
    return id;
  }

  async generate(input: AdventureGenerationInput): Promise<AdventureGenerationOutput> {
    const model = await this.resolveModel();
    if (!staysHome(this) && !input.stillOverseas()) throw new NoConsentError();
    const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        temperature: 0.7,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: buildAdventureSystemPrompt(input.theme) + LOCAL_JSON_FORMAT_INSTRUCTIONS },
          { role: 'user', content: buildUserPrompt(input) },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`로컬 LLM 호출 실패 (HTTP ${res.status})`);
    }
    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new Error('로컬 LLM 응답에 message.content가 없습니다');
    }
    return adventureGenerationOutputSchema.parse(normalizeLocalOutput(extractJsonObject(content)));
  }
}
