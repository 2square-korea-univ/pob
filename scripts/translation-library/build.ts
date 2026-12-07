/**
 * 받은 배치 결과를 거르고 서버가 읽는 번역 묶음 파일로 쓴다. OpenAI를 부르지 않는다.
 *
 *   tsx scripts/translation-library/build.ts --work <폴더> [--theme normal] [--out server/translations]
 *
 * 거르기는 서버 번역기의 검사를 그대로 쓰고(응답 스키마·길이, 원문 민감 표현 누출), 묶음은 다른 사람 기록에도
 * 다시 쓰이니 몇 가지를 더 본다: 번역문 자체의 의료·회사·돈·주소 낱말, 닳은 표현('왕국의 ○○' 등), 현실 낱말 남음,
 * 아라비아 숫자. 걸러진 이유별 수는 <작업 폴더>/build-<테마>.json에 남긴다.
 */
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { extractActivities, findPrivacyMatches } from '../../packages/shared/src/index.js';
import { type TranslationOutput, translationOutputSchema } from '../../server/src/llm/openai/translationPrompt.js';
import { leakedPrivacyKinds } from '../../server/src/llm/openai/translator.js';
import type { LibraryEntry } from '../../server/src/llm/library/types.js';
import { batchCost, type BatchOutputLine, GENERATED_ON, splitCustomId } from './batch.js';
import { arg, readJson, readJsonl, REPO_ROOT, type Seed, usd, workDir, writeJson } from './common.js';
import { THEME_BLOCKS } from './themeBlocks.js';

const WORK = workDir();
const THEME = arg('theme') ?? 'normal';
const OUT_DIR = path.resolve(REPO_ROOT, arg('out') ?? 'server/translations', THEME);
/** 이 크기를 넘으면 gzip으로 저장한다 (저장소에 넣기 적당한 크기) */
const PLAIN_LIMIT_BYTES = 10 * 1024 * 1024;

/** 번역의 닳은 표현 — 프롬프트가 쓰지 말라고 한 것들 */
export const CLICHES = [
  '왕국의',
  '오늘도 한 걸음',
  '내일의 모험',
  '당신과 함께',
  '한층 더 단단해진',
  '견습 기사',
  '마나의 성배',
];

/**
 * 번역문에 남으면 안 되는 현실 낱말 (평가 스크립트의 목록을 넓힌 것).
 * 묶음은 그 기록을 쓴 사람이 아닌 사람에게도 나가므로, 현실이 덜 옮겨진 번역은 미리 뺀다.
 */
export const LITERAL =
  /버스|지하철|지옥철|출근|퇴근|회사|사무실|헬스장|헬스|러닝머신|엑셀|보고서|면접|토익|넷플|유튜브|인스타|카톡|단톡|이메일|스마트폰|핸드폰|휴대폰|노트북|컴퓨터|와이파이|충전기|편의점|마트|화장실|카페|아메리카노|라떼|택시|자동차|엘리베이터|아파트|학원|자격증|이력서|자소서|월급|택배|세탁기|청소기|에어컨|분유|냉장고|김치찌개|오답노트|복권|km|kg|PT/i;

/** 같은 씨앗 안에서 제목 글자 겹침(바이그램 다이스)이 이 이상이면 같은 변주로 본다 */
const TWIN_TITLE = 0.6;

function titleSimilarity(a: string, b: string): number {
  const grams = (s: string) => {
    const t = s.replace(/[\s.,!?~…'"“”‘’]/g, '');
    return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2)));
  };
  const x = grams(a);
  const y = grams(b);
  if (x.size === 0 || y.size === 0) return a === b ? 1 : 0;
  let common = 0;
  for (const g of x) if (y.has(g)) common++;
  return (2 * common) / (x.size + y.size);
}

export interface RejectReason {
  reason: string;
  detail?: string;
}

/**
 * 묶음 이야기. 칭호 칸은 묶음에 넣지 않는다(키워드 엔진이 사용자 기록으로 고른다).
 * 칸이 생기기 전에 만든 배치 응답에는 자유 칭호(titleBadge)가 있어 거르기와 ref 참고로만 본다.
 */
const libraryStorySchema = translationOutputSchema.omit({ titleSlot: true });
type LibraryStory = Omit<TranslationOutput, 'titleSlot'> & { titleBadge?: string };

export function screen(
  seed: Seed,
  raw: unknown,
  theme = 'normal',
): { ok: true; story: LibraryStory } | ({ ok: false } & RejectReason) {
  const parsed = libraryStorySchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, reason: '길이·형식', detail: `${issue.path.join('.')}: ${issue.message}` };
  }
  const freeTitle = (raw as { titleBadge?: unknown }).titleBadge;
  const story: LibraryStory = { ...parsed.data, titleBadge: typeof freeTitle === 'string' ? freeTitle : undefined };
  const shared = [story.title, story.subtitle, ...story.narrative, story.titleBadge ?? '', story.shareCardText];
  const leaked = leakedPrivacyKinds(seed.text, shared);
  if (leaked.length) return { ok: false, reason: '원문 민감 표현 누출', detail: leaked.join(',') };

  // 판타지 문구에는 지어낸 높임 이름(정령님·이장님)이 많아 이름 감지는 원문 누출로만 본다.
  // 숫자를 그대로 두는 테마는 "수련길 5km"가 주소("○○길 5")로 읽혀 주소도 원문 누출로만 본다 (씨앗에는 주소가 없다)
  const fantasy = [story.title, ...story.narrative, story.titleBadge ?? '', story.shareCardText].join('\n');
  const sensitive = findPrivacyMatches(fantasy).filter(
    (m) => m.kind !== 'name' && !(theme !== 'normal' && m.kind === 'address'),
  );
  if (sensitive.length) {
    return { ok: false, reason: '번역문에 개인정보·의료 낱말', detail: sensitive.map((m) => m.text).join(',') };
  }
  const cliche = CLICHES.find((c) => fantasy.includes(c));
  if (cliche) return { ok: false, reason: '닳은 표현', detail: cliche };
  if (/\S+ 자$/.test(story.title.trim())) return { ok: false, reason: '닳은 표현', detail: `칭호형 제목 ${story.title}` };
  if (theme === 'normal') {
    const literal = fantasy.match(LITERAL);
    if (literal) return { ok: false, reason: '현실 낱말 남음', detail: literal[0] };
    if (/\d/.test(fantasy)) return { ok: false, reason: '아라비아 숫자', detail: fantasy.match(/\S*\d\S*/)?.[0] };
    return { ok: true, story };
  }
  // 상태창·하루강호는 숫자를 원문 그대로 살리는 테마다. 상태창은 무대가 지금 도시라 현실 낱말을 보지 않는다
  const block = THEME_BLOCKS[theme];
  const banned = fantasy.match(block.banned);
  if (banned) return { ok: false, reason: '테마 금지 낱말', detail: banned[0] };
  if (block.checkLiteral) {
    const literal = fantasy.replace(/km|kg/gi, '').match(LITERAL);
    if (literal) return { ok: false, reason: '현실 낱말 남음', detail: literal[0] };
  }
  return { ok: true, story };
}

function main() {
  const seeds = new Map(readJson<Seed[]>(path.join(WORK, 'seeds.json')).map((s) => [s.id, s]));
  const outDir = path.join(WORK, 'out');
  const files = readdirSync(outDir).filter((f) => f.endsWith('.jsonl') && !f.endsWith('.errors.jsonl'));

  const entries: LibraryEntry[] = [];
  const reasons: Record<string, number> = {};
  const examples: Record<string, string[]> = {};
  const seen = new Set<string>();
  let total = 0;
  let outside = 0;
  const reject = (reason: string, detail: string) => {
    reasons[reason] = (reasons[reason] ?? 0) + 1;
    (examples[reason] ??= []).length < 8 && examples[reason].push(detail);
  };

  for (const file of files) {
    for (const line of readJsonl<BatchOutputLine>(path.join(outDir, file))) {
      const [seedId, variant, theme] = splitCustomId(line.custom_id);
      if (theme !== THEME || seen.has(line.custom_id)) continue;
      seen.add(line.custom_id);
      const seed = seeds.get(seedId);
      if (!seed) {
        // 파일럿에서 번역했지만 분류별로 고를 때 빠진 씨앗 — 변주가 하나뿐이라 묶음에 넣지 않는다
        outside++;
        continue;
      }
      total++;
      const body = line.response?.body;
      if (!body || line.response?.status_code !== 200 || body.status !== 'completed') {
        reject('호출 실패·미완료', `${line.custom_id} ${line.error?.code ?? body?.status ?? line.response?.status_code}`);
        continue;
      }
      const text = (body.output ?? [])
        .filter((o) => o.type === 'message')
        .flatMap((o) => o.content ?? [])
        .filter((c) => c.type === 'output_text')
        .map((c) => c.text ?? '')
        .join('');
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        reject('JSON 아님', line.custom_id);
        continue;
      }
      const result = screen(seed, raw, THEME);
      if (!result.ok) {
        reject(result.reason, `${seed.text} → ${result.detail ?? ''}`);
        continue;
      }
      const { story } = result;
      entries.push({
        id: `${THEME}-${seedId}-v${String(variant).padStart(2, '0')}`,
        theme: THEME,
        seedId,
        seed: seed.text,
        category: seed.category,
        activities: extractActivities(seed.text, []).map((h) => h.id),
        keywords: seed.keywords,
        title: story.title,
        narrative: story.narrative,
        subtitle: story.subtitle,
        shareCardText: story.shareCardText,
        heroTheme: story.heroTheme,
        ref: { titleBadge: story.titleBadge ?? '' },
        model: body.model ?? 'unknown',
        generatedOn: GENERATED_ON,
      });
    }
  }

  // 같은 씨앗의 변주끼리 제목이 거의 같으면 뒤의 것을 뺀다 ("하늘마차 꽁지만 봤어요" · "구름마차 꽁지만 봤어요").
  // 매번 새로워야 하는데, 앞 판(최근 이야기 없이 만든 넷)에서 같은 비유로 모이는 일이 있었다
  entries.sort((a, b) => a.id.localeCompare(b.id));
  const kept: LibraryEntry[] = [];
  for (const entry of entries) {
    const twin = kept.find((k) => k.seedId === entry.seedId && titleSimilarity(k.title, entry.title) >= TWIN_TITLE);
    if (twin) {
      reject('같은 씨앗 변주와 제목 겹침', `${entry.seed} → 「${entry.title}」 ≈ 「${twin.title}」`);
      continue;
    }
    kept.push(entry);
  }
  entries.splice(0, entries.length, ...kept);
  const jsonl = entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
  mkdirSync(OUT_DIR, { recursive: true });
  for (const f of ['library.jsonl', 'library.jsonl.gz']) {
    if (existsSync(path.join(OUT_DIR, f))) rmSync(path.join(OUT_DIR, f));
  }
  const plainBytes = Buffer.byteLength(jsonl);
  const gzip = plainBytes > PLAIN_LIMIT_BYTES;
  const written = path.join(OUT_DIR, gzip ? 'library.jsonl.gz' : 'library.jsonl');
  const content = gzip ? gzipSync(jsonl, { level: 9 }) : Buffer.from(jsonl, 'utf8');
  writeFileSync(written, content);
  const bytes = content.length;

  const seedCount = new Set(entries.map((e) => e.seedId)).size;
  const rejected = total - entries.length;
  const cost = batchCost(outDir).reduce((s, r) => s + r.micro, 0);
  const summary = {
    theme: THEME,
    seeds: seedCount,
    responses: total,
    outsideSelection: outside,
    kept: entries.length,
    rejected,
    rejectedRate: total ? rejected / total : 0,
    reasons,
    examples,
    file: path.relative(REPO_ROOT, written),
    bytes,
    plainBytes,
    batchCostMicro: cost,
  };
  writeJson(path.join(WORK, `build-${THEME}.json`), summary);
  console.log(
    `${THEME}: 응답 ${total} → 남김 ${entries.length} (걸러짐 ${rejected}, ${((rejected / Math.max(1, total)) * 100).toFixed(1)}%)` +
      ` · 씨앗 ${seedCount} · ${path.relative(REPO_ROOT, written)} ${(bytes / 1e6).toFixed(2)}MB (풀면 ${(plainBytes / 1e6).toFixed(2)}MB)` +
      ` · 배치 비용 합계 ${usd(cost, 4)}`,
  );
  for (const [r, n] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) console.log(`  ${r}: ${n}`);
}

main();
