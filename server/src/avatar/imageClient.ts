/**
 * 셀카 → 내 캐릭터 시트 한 장 (OpenAI 이미지 편집 /v1/images/edits).
 *
 * 보내는 것: 셀카 한 장(앱이 768 안으로 줄여 JPEG로 다시 저장했고, 서버가 촬영 위치·기기 정보를 한 번 더 지운 것)과
 * 화풍 시트(노말 윤슬 여섯 모습, server/avatar-kit/style-sheet.png), 그리고 아래 프롬프트. 계정·기록·이름은 보내지 않는다.
 * 받는 것: 1536×1024 PNG 한 장 (자홍 바탕 위 여섯 모습). 셀카 바이트는 이 호출이 끝나면 아무 데도 남지 않는다.
 *
 * 잰 값 (2026-12-11, gpt-image-2, medium, 1536×1024, 셀카 768 + 화풍 시트): 한 번에 약 27초, 약 $0.064
 * (입력 2,957 토큰 중 그림 2,560 · 출력 그림 1,372 토큰). low는 약 13초·$0.027이지만 테두리가 무르다.
 * 실패는 전부 ImageCallError로 던지고 넘김(고르기·지금 모습)은 부르는 쪽이 한다.
 * 키가 거절되거나(401) 크레딧이 끝나면(429 insufficient_quota) 10분 동안 부르지 않는다 — 그동안 셀카는 닫힌다.
 */

export type ImageFailureKind = 'auth' | 'quota' | 'blocked' | 'rate_limit' | 'timeout' | 'http' | 'network' | 'invalid';

export class ImageCallError extends Error {
  constructor(
    readonly kind: ImageFailureKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ImageCallError';
  }
}

export interface ImageResult {
  png: Buffer;
  model: string;
  costMicro: number;
  latencyMs: number;
}

/** 시트 한 장을 그리는 쪽 — 운영은 OpenAI, 시험은 가짜 */
export interface AvatarImageGenerator {
  /** 지금 부를 수 있는지 (키가 거절됐거나 크레딧이 끝나 쉬는 중이면 false) */
  available(): boolean;
  generateSheet(selfie: { bytes: Buffer; mime: 'image/jpeg' | 'image/png' }, styleSheet: Buffer): Promise<ImageResult>;
}

/** 이미지 모델 가격 (100만 토큰당 $). 2026-12-11 기준 gpt-image-2·2.5·2.6 같다 */
const IMAGE_PRICE = { textInput: 5, imageInput: 8, imageOutput: 30 };
/** 응답을 받지 못한 호출의 어림 비용 (µ$) — 끝까지 그렸다고 보고 잰 값보다 넉넉히 */
export const IMAGE_TIMEOUT_COST_MICRO = 80_000;
export const IMAGE_TIMEOUT_MS = 120_000;
const BLOCK_MS = 10 * 60 * 1000;

export const SHEET_PROMPT = `Image 1 is a selfie photo of a person. Image 2 is the character sheet of a cozy game hero: high-density pixel art, chibi proportions (big head, small body), dark brown pixel outlines, soft cel shading, six mood poses in a 3 by 2 grid on a flat magenta background.
Top row, left to right: lively (jumping, waving, big open smile), full and content (sitting cross-legged, eyes closed, hands on belly, small bowl with chopsticks beside), refreshed (standing, both fists raised, white towel around neck, eyes happily closed).
Bottom row, left to right: resting (lying asleep on a round cushion under a blue blanket), stiff (standing bent, one hand on lower back, leaning on a wooden walking stick, wry face), tired (standing slumped, droopy eyes, sweat drop, cloth tote bag on shoulder).

Make a new character sheet with exactly the same art style, pixel density, grid layout, six poses, expressions and props, but the hero is a cute chibi pixel-art version of the person in Image 1.
Keep from the person: hairstyle, hair length and hair color, bangs, eyebrow and eye shape, glasses and earrings if any, facial hair if any, skin tone, overall vibe. No knit hat, so the hairstyle shows.
Keep the cozy winter adventurer outfit from Image 2: green knit scarf, blue zip-up jacket, brown pants, white sneakers, little backpack straps.
The same person in all six poses. Each pose sits centered in its own cell of the 3 by 2 grid, whole body inside its cell with some margin, nothing crossing into another cell.
Background: one flat solid magenta (#FF00FF) everywhere, no floor, no shadow, no gradient. Use magenta only for the background, never on the character.
Avoid: text, letters, numbers, frames, grid lines, photo realism, blur, extra characters.`;

interface RawImageResponse {
  data?: { b64_json?: string }[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    input_tokens_details?: { text_tokens?: number; image_tokens?: number };
    output_tokens_details?: { text_tokens?: number; image_tokens?: number };
  };
  error?: { code?: string; message?: string };
}

export function imageCostMicro(usage: RawImageResponse['usage']): number {
  if (!usage) return IMAGE_TIMEOUT_COST_MICRO;
  const imageIn = usage.input_tokens_details?.image_tokens ?? 0;
  const textIn = usage.input_tokens_details?.text_tokens ?? Math.max(0, (usage.input_tokens ?? 0) - imageIn);
  const out = usage.output_tokens ?? 0;
  return Math.round(textIn * IMAGE_PRICE.textInput + imageIn * IMAGE_PRICE.imageInput + out * IMAGE_PRICE.imageOutput);
}

export interface OpenAiImageOptions {
  apiKey: string;
  baseUrl?: string;
  model: string;
  quality: 'low' | 'medium' | 'high';
  fetchImpl?: typeof fetch;
  now?: () => number;
  log?: (message: string) => void;
  /** 응답 한 번마다 그 비용(µ$) — 하루 비용 상한(llm/budget.ts)이 더한다 */
  onCost?: (microUsd: number) => void;
}

export class OpenAiImageGenerator implements AvatarImageGenerator {
  private blockedUntil = 0;
  private warned = new Set<string>();
  private baseUrl: string;
  private fetchImpl: typeof fetch;
  private now: () => number;
  private log: (message: string) => void;
  private onCost: (microUsd: number) => void;

  constructor(private options: OpenAiImageOptions) {
    this.baseUrl = (options.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((m) => console.warn(m));
    this.onCost = options.onCost ?? (() => {});
  }

  available(): boolean {
    return this.now() >= this.blockedUntil;
  }

  private block(kind: 'auth' | 'quota') {
    this.blockedUntil = this.now() + BLOCK_MS;
    if (!this.warned.has(kind)) {
      this.warned.add(kind);
      this.log(
        kind === 'quota'
          ? '[avatar] OpenAI 크레딧이 끝났거나 한도를 넘었다 (429 insufficient_quota) — 셀카 캐릭터를 닫고 고르기로 보낸다. 10분마다 다시 본다.'
          : '[avatar] OpenAI 키가 거절됐다 (401) — 셀카 캐릭터를 닫고 고르기로 보낸다. 10분마다 다시 본다.',
      );
    }
  }

  async generateSheet(selfie: { bytes: Buffer; mime: 'image/jpeg' | 'image/png' }, styleSheet: Buffer): Promise<ImageResult> {
    if (!this.available()) throw new ImageCallError('blocked', '이미지 생성을 쉬는 중');
    const form = new FormData();
    form.append('model', this.options.model);
    form.append('prompt', SHEET_PROMPT);
    form.append('size', '1536x1024');
    form.append('quality', this.options.quality);
    form.append('output_format', 'png');
    form.append('n', '1');
    form.append('image[]', new Blob([new Uint8Array(selfie.bytes)], { type: selfie.mime }), selfie.mime === 'image/png' ? 'selfie.png' : 'selfie.jpg');
    form.append('image[]', new Blob([new Uint8Array(styleSheet)], { type: 'image/png' }), 'style.png');

    const started = this.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/images/edits`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.options.apiKey}` },
        body: form,
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      if (controller.signal.aborted) {
        this.onCost(IMAGE_TIMEOUT_COST_MICRO);
        throw new ImageCallError('timeout', `이미지 생성 시간 초과 (${IMAGE_TIMEOUT_MS}ms)`);
      }
      throw new ImageCallError('network', `이미지 생성 연결 실패: ${(error as Error).message}`);
    }
    let json: RawImageResponse;
    try {
      json = (await res.json()) as RawImageResponse;
    } catch {
      clearTimeout(timer);
      throw new ImageCallError('invalid', `이미지 생성 응답을 읽지 못함 (${res.status})`, res.status);
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      const code = json.error?.code ?? '';
      if (res.status === 401 || res.status === 403) {
        this.block('auth');
        throw new ImageCallError('auth', `이미지 생성 키 거절 (${res.status})`, res.status);
      }
      if (res.status === 429 && code === 'insufficient_quota') {
        this.block('quota');
        throw new ImageCallError('quota', '이미지 생성 크레딧 없음', res.status);
      }
      if (res.status === 429) throw new ImageCallError('rate_limit', '이미지 생성 몰림 (429)', res.status);
      throw new ImageCallError('http', `이미지 생성 실패 (${res.status} ${code})`, res.status);
    }
    const cost = imageCostMicro(json.usage);
    this.onCost(cost);
    const b64 = json.data?.[0]?.b64_json;
    if (!b64) throw new ImageCallError('invalid', '이미지 생성 응답에 그림이 없음');
    return { png: Buffer.from(b64, 'base64'), model: this.options.model, costMicro: cost, latencyMs: this.now() - started };
  }
}
