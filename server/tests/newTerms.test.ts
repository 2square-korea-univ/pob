import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { afterAll, describe, expect, it } from 'vitest';

import { isDay, koreanDay, NEW_TERMS_DAY, newTermsAt, readNewTerms } from '../../packages/shared/src/newTerms.js';
import { LEGAL_DOCS, type LegalDoc } from '../../src/components/legal/legalDocs.js';
import { LEGAL_CHANGES, NEXT_LEGAL_DOCS } from '../../src/components/legal/legalNext.js';
import { FEATURES_LOADING, settleFeatures } from '../../src/state/featureFlags.js';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db/index.js';
import { envSchema } from '../src/env.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { createSite, loadWebBuild } from '../src/web.js';

/** 바뀐 약관의 시행일 (packages/shared/src/newTerms.ts) — 고정한 시계로 앞·순간·뒤를 본다 */

const START = Date.parse(`${NEW_TERMS_DAY}T00:00:00+09:00`);

describe('시행일', () => {
  it('한국 시각 0시에 시행된다', () => {
    expect(newTermsAt(START - 1)).toEqual({ day: NEW_TERMS_DAY, inForce: false });
    expect(newTermsAt(START)).toEqual({ day: NEW_TERMS_DAY, inForce: true });
    expect(newTermsAt(START + 86_400_000).inForce).toBe(true);
  });

  it('미룰 수는 있고 앞당기지는 못한다', () => {
    const later = '2027-02-01';
    expect(newTermsAt(START, later)).toEqual({ day: later, inForce: false });
    expect(newTermsAt(Date.parse(`${later}T00:00:00+09:00`), later).inForce).toBe(true);
    expect(newTermsAt(START - 1, '2026-12-01')).toEqual({ day: NEW_TERMS_DAY, inForce: false });
  });

  it('서버 설정은 진짜 있는 날짜만 받는다 — 틀리면 서버가 뜨지 않는다', () => {
    const read = (value: string) => envSchema.parse({ NEW_TERMS_POSTPONED_TO: value }).NEW_TERMS_POSTPONED_TO;
    expect(read('')).toBeUndefined();
    expect(read('2027-02-01')).toBe('2027-02-01');
    for (const bad of ['2027-2-1', '2027-02-30', '2월 1일', 'off', '2027-02-01T00:00:00+09:00']) expect(() => read(bad), bad).toThrow();
  });

  it('GET /features가 서버 시계로 알려 준다', async () => {
    const ask = async (now: number, newTermsPostponedTo?: string) => {
      const app = createApp({
        db: createDb(':memory:').db,
        provider: new MockAdventureProvider(),
        jwtSecret: 'terms-test',
        corsOrigin: '*',
        quiet: true,
        clock: () => now,
        newTermsPostponedTo,
      });
      return ((await (await app.request('/features')).json()) as { newTerms: unknown }).newTerms;
    };
    expect(await ask(START - 1)).toEqual({ day: NEW_TERMS_DAY, inForce: false });
    expect(await ask(START)).toEqual({ day: NEW_TERMS_DAY, inForce: true });
    expect(await ask(START, '2027-02-01')).toEqual({ day: '2027-02-01', inForce: false });
  });

  it('앱은 서버 답만 믿고, 못 받으면 마지막 답을 지킨다', () => {
    expect(readNewTerms({ social: true })).toEqual({ day: NEW_TERMS_DAY, inForce: false }); // 옛 서버
    expect(readNewTerms({ newTerms: { day: '곧', inForce: true } }).inForce).toBe(false);
    // 처음부터 서버에 닿지 못하면 들은 것이 없다 — 옛 날짜로 안내를 띄우지 않는다
    expect(settleFeatures(settleFeatures(FEATURES_LOADING, null, 0), null, 10_000)).toMatchObject({ status: 'unreachable', newTerms: null });
    const on = settleFeatures(FEATURES_LOADING, { newTerms: { day: '2027-02-01', inForce: true } }, 0);
    const lost = settleFeatures(settleFeatures(on, null, 1_000), null, 100_000);
    expect(lost).toMatchObject({ status: 'unreachable', newTerms: { day: '2027-02-01', inForce: true } });
  });

  it('날짜 읽기', () => {
    expect(koreanDay('2027-01-02')).toBe('2027년 1월 2일');
    expect(['2027-01-02', '2028-02-29'].every(isDay)).toBe(true);
    expect(['2027-02-29', '2027-13-01', '', '2027-01-2'].some(isDay)).toBe(false);
  });
});

describe('앱 밖 페이지의 시행일', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-terms-'));
  const DAY = koreanDay(NEW_TERMS_DAY);
  const pages = {
    'privacy.html': '지금 처리방침, DAY부터 바뀜',
    'privacy/next.html': '바뀔 처리방침, DAY부터',
    '_inforce/privacy.html': '바뀐 처리방침, 시행 DAY',
    'terms.html': '지금 약관, DAY부터 바뀜',
    'terms/next.html': '바뀔 약관, DAY부터',
    '_inforce/terms.html': '바뀐 약관, 시행 DAY',
    'plan.html': '계획, DAY',
  };
  for (const [file, text] of Object.entries(pages)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text.replace('DAY', DAY));
  }
  afterAll(() => fs.rmSync(dir, { recursive: true }));

  const get = (url: string, now: number, postponedTo?: string) =>
    createSite(new Hono(), loadWebBuild(dir), undefined, undefined, () => newTermsAt(now, postponedTo)).request(url);
  const text = async (...args: Parameters<typeof get>) => (await get(...args)).text();

  it('시행 전에는 지금 전문과 바뀔 전문을 낸다', async () => {
    expect(await text('/privacy', START - 1)).toBe(`지금 처리방침, ${DAY}부터 바뀜`);
    expect(await text('/terms', START - 1)).toBe(`지금 약관, ${DAY}부터 바뀜`);
    expect(await text('/privacy/next', START - 1)).toBe(`바뀔 처리방침, ${DAY}부터`);
  });

  it('시행되는 순간 같은 주소가 바뀐 전문이 되고, 바뀔 전문 주소는 그리로 보낸다', async () => {
    for (const now of [START, START + 86_400_000]) {
      expect(await text('/privacy', now)).toBe(`바뀐 처리방침, 시행 ${DAY}`);
      expect(await text('/terms/', now)).toBe(`바뀐 약관, 시행 ${DAY}`);
      const next = await get('/terms/next', now);
      expect([next.status, next.headers.get('location')]).toEqual([302, '/terms']);
    }
  });

  it('시행 뒤의 전문은 제 주소로 미리 열리지 않는다', async () => {
    for (const url of ['/_inforce/privacy', '/_inforce/privacy.html']) expect((await get(url, START - 1)).status).toBe(404);
  });

  it('서버가 미루면 시행도 날짜도 그날로 바뀌고, 다른 화면은 그대로다', async () => {
    const later = '2027-02-01';
    expect(await text('/privacy', START, later)).toBe('지금 처리방침, 2027년 2월 1일부터 바뀜');
    expect(await text('/terms/next', START, later)).toBe('바뀔 약관, 2027년 2월 1일부터');
    expect(await text('/privacy', Date.parse(`${later}T00:00:00+09:00`), later)).toBe('바뀐 처리방침, 시행 2027년 2월 1일');
    expect(await text('/privacy', START - 1, '2026-12-01')).toBe(`지금 처리방침, ${DAY}부터 바뀜`);
    expect(await text('/plan', START, later)).toBe(`계획, ${DAY}`);
  });
});

describe('바뀔 전문', () => {
  const lines = (doc: LegalDoc) => doc.sections.flatMap((s) => s.lines.map((l) => `${s.heading} | ${typeof l === 'string' ? l : `${l[0]} | ${l[1]}`}`));
  const diff = (id: 'privacy' | 'terms') => {
    const [now, next] = [lines(LEGAL_DOCS[id]), lines(NEXT_LEGAL_DOCS[id])];
    const short = (l: string) => l.split(' | ').slice(0, -1).concat(l.split(' | ').at(-1)!.slice(0, 14)).join(' | ');
    return { gone: now.filter((l) => !next.includes(l)).map(short), added: next.filter((l) => !now.includes(l)).map(short) };
  };

  it('지금 전문과 다른 줄은 알린 것뿐이다', () => {
    expect(diff('privacy')).toMatchInlineSnapshot(`
      {
        "added": [
          "모으는 것 | 로그인 확인 | 이은 로그인으로 마지막에 ",
          "모으는 것 | 나이 구간 | 만 14세 미만, 만 14",
          "모으는 것 | 닉네임 | 내가 정한 닉네임과 마지막",
          "모으는 것 | 친구 | 친구 초대 코드와 누가 누",
          "모으는 것 | 기기에 두는 것 | 로그인 토큰, 테마, 튜토",
          "쓰는 곳 | 나이 구간에 맞춰 광장, ",
          "쓰는 곳 | 이은 로그인이 끊겼는지 알",
          "쓰는 곳 | 광장 글과 초대가 누구의 ",
          "보관 기간 | 계정을 지우면 쓰던 닉네임",
          "만 14세 미만 | 보호자 동의 절차를 준비하",
          "만 14세 미만 | 전부터 쓰던 계정에서 만 ",
          "만 14세 미만 | 만 14세 미만의 기록 원",
          "만 14세 미만 | 이미 있는 기록은 보호자 ",
        ],
        "gone": [
          "모으는 것 | 친구 | 친구 초대 코드와 누가 누",
          "모으는 것 | 기기에 두는 것 | 로그인 토큰, 테마, 튜토",
          "만 14세 미만 | 보호자 동의 절차가 생기기",
          "만 14세 미만 | 만 14세 미만의 정보가 ",
        ],
      }
    `);
    expect(diff('terms')).toMatchInlineSnapshot(`
      {
        "added": [
          "쓸 수 있는 사람 | 만 14세 이상. 나이 구",
          "쓸 수 있는 사람 | 전부터 쓰던 계정은 고르기",
          "쓸 수 있는 사람 | 만 14세 미만은 보호자 ",
          "쓸 수 있는 사람 | 과외 글은 만 19세 이상",
          "계정 | 카카오에서 하루던전 연결을",
          "계정 | 닉네임은 서로 겹치지 않고",
        ],
        "gone": [
          "쓸 수 있는 사람 | 만 14세 이상. 처음 실",
        ],
      }
    `);
  });

  it('안내에는 아직 알리지 않은 기능(파티)을 넣지 않는다', () => {
    expect(JSON.stringify([LEGAL_CHANGES, NEXT_LEGAL_DOCS])).not.toMatch(/파티|별핀/);
  });
});
