import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { legalPage } from '../../scripts/pwa/legal-pages.mjs';
import { koreanDay, NEW_TERMS_DAY } from '../../packages/shared/src/newTerms';
import { LEGAL_DOCS } from '../../src/components/legal/legalDocs';
import { LEGAL_CHANGES, legalChangesLead, legalNextNote, NEXT_LEGAL_DOCS } from '../../src/components/legal/legalNext';

/**
 * 앱 밖 도움 페이지(public/)는 앱 화면의 단추 이름을 그대로 적는다. 이름이 바뀌면 앱을 지운 사람이 계정을 지울 길을 잃는다.
 */

const root = path.resolve(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const strongs = (html: string) => [...html.matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) => m[1]!);

/** 화면에 그려지는 글만 뽑는다. 파일 전체에서 찾으면 주석에 남은 옛 이름도 맞다고 나온다 */
const drawnIn = (file: string) =>
  [...read(file).matchAll(/(?:label|confirmLabel)="([^"]+)"|title: '([^']+)'|<Text[^>]*>\s*([^<{]+?)\s*(?:<\/Text>|\{)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

const plain = (html: string) => html.replace(/<[^>]+>/g, '\n').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const LOAD = '다른 기기 기록 불러오기';
const drawn = [
  LOAD,
  ...[
    'src/components/legal/AccountDelete.tsx',
    'src/app/(tabs)/_layout.tsx',
    'src/app/adventure/[id].tsx',
    'src/components/avatar/AvatarLine.tsx',
    'src/components/avatar/SelfieFlow.tsx',
  ].flatMap(drawnIn),
];

describe('앱 밖 도움 페이지', () => {
  it.each(['public/delete-account.html', 'public/support.html'])('%s의 단추 이름이 앱 화면에 있다', (file) => {
    const names = strongs(read(file));
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(drawn).toContain(name);
  });

  it('기록을 불러오는 화면의 이름이 나이 확인 화면의 단추와 화면 제목에 있다', () => {
    for (const file of ['src/components/legal/AgeGate.tsx', 'src/components/login/ContinueView.tsx']) expect(drawnIn(file)).toContain(LOAD);
  });

  // 배포 이미지는 이 스크립트를 node로 바로 돌린다. enum처럼 node가 못 지우는 문법이 legalDocs.ts에 들어오면 이미지 빌드가 멈춘다
  it.runIf(process.features.typescript)('node로 바로 돌려 지금 전문과 바뀔 전문 페이지를 만든다', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-legal-'));
    fs.copyFileSync(path.join(root, 'public/help.css'), path.join(out, 'help.css'));
    execFileSync(process.execPath, ['--no-warnings', path.join(root, 'scripts/pwa/legal-pages.mjs'), out]);
    const made = (fs.readdirSync(out, { recursive: true }) as string[]).filter((f) => f.endsWith('.html')).sort();
    expect(made).toEqual(['_inforce/privacy.html', '_inforce/terms.html', 'privacy.html', 'privacy/next.html', 'terms.html', 'terms/next.html']);
    fs.rmSync(out, { recursive: true });
  });

  it('문의 주소는 처리방침과 같다', () => {
    const address = /'개인정보 문의', '([^']+)'/.exec(read('src/components/legal/legalDocs.ts'))![1]!;
    for (const file of ['public/delete-account.html', 'public/support.html']) {
      const mails = [...read(file).matchAll(/mailto:([^?"]+)/g)].map((m) => m[1]);
      expect(mails, file).toEqual([address]);
    }
  });

  // 운영은 Cloudflare를 지난다. 표시가 없으면 주소가 "[email protected]"로 바뀌어 스크립트를 안 돌리는 곳에서는 읽을 수 없다
  it('문의 주소는 Cloudflare가 가리지 않게 표시해 둔다', () => {
    const pages = [read('public/delete-account.html'), read('public/support.html'), ...(['privacy', 'terms'] as const).flatMap((id) => [legalPage(id), legalPage(id, 'next'), legalPage(id, 'inforce')])];
    for (const html of pages) {
      expect(html).toContain('@');
      expect(html.replace(/<!--email_off-->[\s\S]*?<!--\/email_off-->/g, '')).not.toContain('@');
    }
  });

  it('앱 밖 처리방침·약관에 앱과 같은 글이 모두 있다', () => {
    for (const id of ['privacy', 'terms'] as const) {
      for (const [html, doc] of [[legalPage(id), LEGAL_DOCS[id]], [legalPage(id, 'next'), NEXT_LEGAL_DOCS[id]]] as const) {
        const text = plain(html);
        for (const section of doc.sections) {
          expect(text).toContain(section.heading);
          for (const line of section.lines.flat()) expect(text).toContain(line);
        }
      }
    }
  });

  it('지금 전문 맨 위에 바뀌는 내용과 시행일이 있고, 그 전까지 지금 전문이 유효하다고 적는다', () => {
    const day = koreanDay(NEW_TERMS_DAY);
    for (const id of ['privacy', 'terms'] as const) {
      const html = legalPage(id);
      const [notice, current] = [html.slice(0, html.indexOf('지금 전문</strong>')), html.slice(html.indexOf('지금 전문</strong>'))].map(plain);
      expect(notice).toContain(legalChangesLead(day));
      for (const section of LEGAL_CHANGES) for (const line of section.lines.flat()) expect(notice).toContain(line);
      for (const href of ['/terms/next', '/privacy/next', '/delete-account']) expect(html).toContain(`href="${href}"`);
      expect(current).toContain(LEGAL_DOCS[id].sections[0]!.heading);
      expect(current, '바뀔 글이 지금 전문에 섞이지 않는다').not.toContain('나이 구간');
      expect(plain(legalPage(id, 'next'))).toContain(legalNextNote(day));
      expect(legalPage(id, 'next')).toContain(`href="/${id}"`);
    }
  });

  it('시행 뒤의 전문에는 바뀐 글만 있고, 안내와 "바뀔"이라는 말이 없다', () => {
    for (const id of ['privacy', 'terms'] as const) {
      const html = legalPage(id, 'inforce');
      const text = plain(html);
      for (const line of NEXT_LEGAL_DOCS[id].sections.flatMap((s) => s.lines.flat())) expect(text).toContain(line);
      expect(text).toContain(`시행 ${koreanDay(NEW_TERMS_DAY)}`);
      expect(text).not.toMatch(/바뀔|지금 전문/);
      expect(html).not.toContain('/next');
    }
  });
});
