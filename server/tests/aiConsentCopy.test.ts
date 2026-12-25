import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  AI_CONSENT,
  AI_CONSENT_LATER,
  AI_CONSENT_SCOPES,
  type AiConsentNotice,
  type AiConsentScope,
  type AiRecipient,
} from '../../packages/shared/src/index.js';
import { LEGAL_DOCS, type LegalDoc } from '../../src/components/legal/legalDocs.js';
import { NEXT_LEGAL_DOCS } from '../../src/components/legal/legalNext.js';
import { recipientsOf } from '../src/ai/consent.js';
import { OpenAiImageGenerator } from '../src/avatar/imageClient.js';
import { OpenRouterJevClient, TregJevClient } from '../src/llm/jev/client.js';
import { OpenAiResponsesClient } from '../src/llm/openai/client.js';
import { OpenAiStatDecider } from '../src/llm/openai/statDecider.js';
import { OpenAiAdventureProvider } from '../src/llm/openai/translator.js';

/**
 * 동의 글(packages/shared/src/aiConsent.ts) — 글과 회사가 판에 묶여 있는지, 처리방침 "국외로 보내는 것"과 맞는지,
 * 쓰지 않는 말이 없는지. 동의는 판에 남으므로, 글이 바뀌었는데 판이 그대로면 읽지 않은 글에 동의한 것이 된다.
 */

/** 사람이 읽는 것과 받는 회사 전부 (판 이름은 뺀다) */
const contentOf = ({ recipients, title, rows, without, agree, refuse }: AiConsentNotice) =>
  JSON.stringify([recipients, title, rows.map((r) => [r.to, r.what, r.why, r.then ?? null]), without, agree, refuse]);
const hashOf = (notice: AiConsentNotice) => createHash('sha256').update(contentOf(notice)).digest('hex').slice(0, 16);

/**
 * 판마다 글의 해시. 글이나 회사를 바꾸면 version을 올리고 여기에 새 줄을 더한다 — 이미 배포한 판의 줄은 고치거나 지우지 않는다
 * (그 판에 동의한 사람이 무엇을 읽었는지의 기록이다).
 */
const PUBLISHED: Record<AiConsentScope, Record<string, string>> = {
  record: { 'record-2026-12-25': '5d7efc80d879217f' },
  selfie: { 'selfie-2026-12-25': '88cb83c8ba58680d' },
};

describe('글과 판', () => {
  it.each(AI_CONSENT_SCOPES)('%s: 글이나 회사가 바뀌면 판도 바뀐다', (scope) => {
    const notice = AI_CONSENT[scope];
    expect(PUBLISHED[scope], `새 판 ${notice.version}의 해시를 PUBLISHED에 더한다`).toHaveProperty([notice.version]);
    expect(hashOf(notice), `${notice.version}의 글이 바뀌었다 — aiConsent.ts의 version을 올리고 PUBLISHED에 새 줄을 더한다`).toBe(
      PUBLISHED[scope][notice.version],
    );
  });

  it.each(AI_CONSENT_SCOPES)('%s: 해시가 글의 모든 칸을 본다', (scope) => {
    const notice = AI_CONSENT[scope];
    // 글에 새 칸이 생기면 contentOf에도 넣는다
    expect(Object.keys(notice).sort()).toEqual(['agree', 'recipients', 'refuse', 'rows', 'title', 'version', 'without']);
    for (const row of notice.rows) for (const key of Object.keys(row)) expect(['to', 'what', 'why', 'then']).toContain(key);
    const edits: AiConsentNotice[] = [
      { ...notice, recipients: notice.recipients.slice(1) },
      { ...notice, title: `${notice.title} ` },
      { ...notice, without: '' },
      { ...notice, agree: '좋아요' },
      { ...notice, refuse: '싫어요' },
      ...(['to', 'what', 'why', 'then'] as const).map((key) => ({ ...notice, rows: notice.rows.map((r, i) => (i === 0 ? { ...r, [key]: '다른 말' } : r)) })),
    ];
    for (const edited of edits) expect(hashOf(edited)).not.toBe(hashOf(notice));
  });

  it('판 이름은 자료마다 다르고, 같은 글에 판이 둘이지 않다 (까닭 없이 다시 묻지 않게)', () => {
    for (const scope of AI_CONSENT_SCOPES) {
      for (const version of Object.keys(PUBLISHED[scope])) expect(version).toMatch(new RegExp(`^${scope}-\\d{4}-\\d{2}-\\d{2}(-\\d+)?$`));
      const hashes = Object.values(PUBLISHED[scope]);
      expect(new Set(hashes).size).toBe(hashes.length);
    }
  });
});

describe('받는 회사', () => {
  /** 동의 글에서 부르는 이름과 처리방침 "국외로 보내는 것"의 줄 */
  const COMPANIES: Record<AiRecipient, { name: string; policy: string; also?: string }> = {
    openai: { name: 'OpenAI', policy: 'OpenAI (미국)' },
    treg: { name: 'Treg', policy: 'Superdesign Dev Pty Ltd (호주)', also: '서비스 이름 Treg' },
    openrouter: { name: 'OpenRouter', policy: 'OpenRouter, Inc. (미국)' },
    typesafe: { name: 'TypeSafe AI', policy: 'TypeSafe AI, Inc. (미국)' },
  };
  /** AI에 보내는 것이 아니라 서버를 두고 잇는 곳 — 이 동의로 끄지 않는다 */
  const HOSTING = ['Little Creek Solutions (미국)', 'Cloudflare (미국)'];

  const overseas = (doc: LegalDoc): Map<string, string> => {
    const section = doc.sections.find((s) => s.heading === '국외로 보내는 것');
    if (!section) throw new Error('처리방침에 "국외로 보내는 것"이 없다');
    return new Map(section.lines.flatMap((line) => (typeof line === 'string' ? [] : [[line[0], line[1]] as const])));
  };
  const textOf = (scope: AiConsentScope) => AI_CONSENT[scope].rows.map((r) => [r.to, r.what, r.why, r.then ?? ''].join('\n')).join('\n');
  const all = Object.keys(COMPANIES) as AiRecipient[];

  it.each([
    ['지금 처리방침', LEGAL_DOCS.privacy],
    ['바뀔 처리방침', NEXT_LEGAL_DOCS.privacy],
  ])('%s: 외부 AI 회사가 동의 글의 회사들과 같다', (_name, doc) => {
    const policy = overseas(doc);
    const asked = new Set(AI_CONSENT_SCOPES.flatMap((scope) => AI_CONSENT[scope].recipients));
    expect([...asked].sort()).toEqual([...all].sort());
    expect([...policy.keys()].sort()).toEqual([...[...asked].map((r) => COMPANIES[r].policy), ...HOSTING].sort());
    for (const r of all) if (COMPANIES[r].also) expect(policy.get(COMPANIES[r].policy)).toContain(COMPANIES[r].also);
  });

  it.each(AI_CONSENT_SCOPES)('%s: 받는 회사는 모두 글에 이름이 있고, 받지 않는 회사는 없다', (scope) => {
    const named = all.filter((r) => textOf(scope).includes(COMPANIES[r].name));
    expect(named.sort()).toEqual([...AI_CONSENT[scope].recipients].sort());
  });

  it('글의 회사가 서버의 진짜 클라이언트가 보내는 곳과 같다 — 빠진 곳도 남는 곳도 없다', () => {
    const client = new OpenAiResponsesClient({ apiKey: 'sk-test' });
    const record = recipientsOf([
      new OpenAiAdventureProvider({ client, model: 'm' }),
      new OpenAiStatDecider({ client, model: 'm' }),
      new TregJevClient('t'),
      new OpenRouterJevClient('o'),
    ]);
    const selfie = recipientsOf([new OpenAiImageGenerator({ apiKey: 'sk-test', model: 'm', quality: 'low' })]);
    expect([...record].sort()).toEqual([...AI_CONSENT.record.recipients].sort());
    expect([...selfie].sort()).toEqual([...AI_CONSENT.selfie.recipients].sort());
  });

  it('회사마다 나라와 보내는 것이 처리방침과 같다', () => {
    const policy = overseas(LEGAL_DOCS.privacy);
    const [openai, treg] = AI_CONSENT.record.rows;
    expect(openai.to).toBe('OpenAI (미국)');
    for (const [said, written] of [['쓴 글', '기록 원문'], ['테마', '테마'], ['최근 이야기', '최근 판타지 제목·서사']]) {
      expect(openai.what).toContain(said);
      expect(policy.get('OpenAI (미국)')).toContain(written);
    }
    // 태그는 Treg로만 간다 (sentOutside.test.ts가 요청 본문을 본다)
    expect(openai.what).not.toContain('태그');
    expect(policy.get('OpenAI (미국)')).not.toContain('태그');
    expect(treg.to).toMatch(/^Treg \(호주.*미국\)$/);
    expect(policy.get(COMPANIES.treg.policy)).toContain('서버는 미국에 있고');
    for (const [said, written] of [['쓴 글', '기록 원문'], ['활동 종류', '태그']]) {
      expect(treg.what).toContain(said);
      expect(policy.get(COMPANIES.treg.policy)).toContain(written);
    }
    expect(treg.then).toContain('미국');

    const [selfie, coat] = AI_CONSENT.selfie.rows;
    for (const row of [selfie, coat]) expect(row.to).toBe('OpenAI (미국)');
    expect(selfie.what).toMatch(/셀카 한 장.*위치/);
    expect(policy.get('OpenAI (미국)')).toMatch(/사진 한 장.*촬영 위치/);
    // 코트에는 셀카가 가지 않는다
    expect(coat.what).toMatch(/캐릭터 그림.*셀카는 빼/);
    expect(policy.get('OpenAI (미국)')).toContain('사진 없이 그려진 캐릭터 그림만');
  });
});

describe('말투', () => {
  const texts = [
    AI_CONSENT_LATER,
    ...AI_CONSENT_SCOPES.flatMap((scope) => {
      const { title, rows, without, agree, refuse } = AI_CONSENT[scope];
      return [title, ...rows.flatMap((r) => [r.to, r.what, r.why, r.then ?? '']), without, agree, refuse];
    }),
  ];
  const found = (words: readonly string[]) => texts.flatMap((t) => words.filter((w) => t.includes(w)).map((w) => `${w} ← ${t}`));

  it('진단하거나 사람을 견주는 말이 없다', () => {
    const DIAGNOSIS = ['진단', '우울', '불안', '장애', '증상', '치료', '환자', '질환', '정신 건강', '상담', '스트레스', '번아웃', '이상 징후'];
    const JUDGEMENT = ['게으', '나약', '부족', '생산성', '순위', '평균', '남들', '다른 사람', '레벨이 낮', '비교'];
    expect(found([...DIAGNOSIS, ...JUDGEMENT])).toEqual([]);
  });

  it('재촉하거나 거절을 나쁘게 만드는 말이 없다', () => {
    const PRESSURE = ['지금 바로', '바로 시작', '서둘', '서두르', '얼른', '어서', '빨리', '놓치', '마감', '한정', '마지막 기회', '꼭 ', '반드시', '필수', '해야'];
    const GUILT = ['후회', '손해', '아쉽', '아쉬', '추천', '권장', '더 좋은', '더 재미', '제대로', '못 써요', '못 해요', '쓸 수 없', '포기', '괜찮으시겠'];
    expect(found([...PRESSURE, ...GUILT])).toEqual([]);
    for (const text of texts) expect(text).not.toMatch(/[!！]|\p{Extended_Pictographic}/u);
  });

  it('내부 이름과 풀어쓰기("~있어요")가 없고, 보내지 않아도 되는 것을 먼저 알린다', () => {
    expect(found(['Jev', 'jev', 'scope', 'version', 'API', 'LLM', '프로바이더', '폴백', '결정기', '키워드 엔진', '번역 묶음', '있어요', '있습니다'])).toEqual([]);
    for (const scope of AI_CONSENT_SCOPES) {
      const { without, agree, refuse } = AI_CONSENT[scope];
      expect(without).toMatch(/^보내지 않/);
      expect(agree).toMatch(/^동의하고 /);
      expect(refuse).not.toBe('');
    }
  });
});
