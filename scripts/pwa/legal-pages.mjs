/**
 * 처리방침·약관을 앱 밖에서 읽는 정적 페이지 (/privacy, /terms). 앱 화면(/legal/privacy)은 처음 온 사람에게 나이 확인을
 * 먼저 띄우고 HTML에 글이 없어, 스토어 심사와 앱을 지운 사람이 읽지 못한다. 글은 앱과 같은 원본 하나
 * (src/components/legal/legalDocs.ts)에서 뽑으므로 따로 고치지 않는다. 바뀐 약관의 시행일 전에는 두 페이지 맨 위에 바뀌는 내용을 넣고,
 * 바뀔 전문(legalNext.ts)을 /privacy/next·/terms/next로 낸다. 시행 뒤에 낼 두 페이지는 _inforce/에 두고 서버가 시계를 보고 바꿔 낸다
 * (server/src/web.ts, 미룬 날짜도 거기서 바꾼다). email_off는 Cloudflare가 문의 주소를 스크립트로 가리지 않게 한다.
 *
 *     node scripts/pwa/legal-pages.mjs <expo export 폴더>      (Node 24 — .ts를 그대로 읽는다. Dockerfile이 부른다)
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { koreanDay, NEW_TERMS_DAY } from '../../packages/shared/src/newTerms.ts';
import { LEGAL_DOCS, LEGAL_DRAFT_NOTE, LEGAL_UPDATED } from '../../src/components/legal/legalDocs.ts';
import { LEGAL_CHANGES, LEGAL_CHANGES_TITLE, legalChangesLead, legalNextNote, NEXT_LEGAL_DOCS } from '../../src/components/legal/legalNext.ts';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const line = (l) => (typeof l === 'string' ? `<p>${esc(l)}</p>` : `<h3>${esc(l[0])}</h3>\n      <p>${esc(l[1])}</p>`);
const other = { privacy: ['/terms', '이용약관'], terms: ['/privacy', '개인정보 처리방침'] };

const day = koreanDay(NEW_TERMS_DAY);

/** 지금 전문 맨 위 — 바뀌는 내용 */
const changes = `    <section class="notice">
      <h2>${esc(LEGAL_CHANGES_TITLE)}</h2>
      <p><strong>${esc(legalChangesLead(day))}</strong></p>
      ${LEGAL_CHANGES.map((s) => `<h3>${esc(s.heading)}</h3>\n      ${s.lines.map((l) => `<p>${esc(typeof l === 'string' ? l : `${l[0]}: ${l[1]}`)}</p>`).join('\n      ')}`).join('\n      ')}
      <p><a href="/terms/next">바뀔 이용약관 전문</a><br><a href="/privacy/next">바뀔 개인정보 처리방침 전문</a><br><a href="/delete-account">계정 지우는 방법</a></p>
    </section>
    <p><strong>지금 전문</strong></p>`;

/**
 * 문서 하나의 HTML. now 지금 전문, next 바뀔 전문, inforce 시행 뒤의 전문
 * @param {'privacy' | 'terms'} id
 * @param {'now' | 'next' | 'inforce'} when
 */
export function legalPage(id, when = 'now') {
  const next = when === 'next';
  const doc = (when === 'now' ? LEGAL_DOCS : NEXT_LEGAL_DOCS)[id];
  const top = when === 'inforce' ? '' : next
    ? `    <section class="notice">\n      <p><strong>${esc(legalNextNote(day))}</strong></p>\n      <p><a href="/${id}">지금 ${esc(doc.title)}</a></p>\n    </section>`
    : changes;
  const sections = doc.sections
    .map((s) => `    <section>\n      <h2>${esc(s.heading)}</h2>\n      ${s.lines.map(line).join('\n      ')}\n    </section>`)
    .join('\n');
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${next ? '바뀔 ' : ''}${esc(doc.title)} | 하루던전</title>
  <link rel="icon" href="/icons/icon-192.png">
  <meta name="description" content="${esc(doc.lead)}">
  <link rel="stylesheet" href="/help.css">
  <script src="/help-theme.js"></script>
</head>
<body>
  <main>
    <a class="brand" href="/"><img src="/icons/icon-192.png" width="44" height="44" alt="">하루던전</a>
    <h1>${next ? '바뀔 ' : ''}${esc(doc.title)}</h1>
    <p>${esc(doc.lead)}</p>
${top}
<!--email_off-->
${sections}
<!--/email_off-->
    <p>${esc(LEGAL_DRAFT_NOTE)}</p>
    <p>${when === 'now' ? `마지막 수정 ${esc(LEGAL_UPDATED)}` : `시행 ${day}`}</p>
    <footer>
      <a href="${other[id][0]}${next ? '/next' : ''}">${next ? '바뀔 ' : ''}${other[id][1]}</a>
      <a href="/delete-account">계정 삭제 요청</a>
      <a href="/support">지원 문의</a>
    </footer>
  </main>
</body>
</html>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2];
  if (!out || !fs.existsSync(path.join(out, 'help.css'))) {
    console.error('쓰는 법: node scripts/pwa/legal-pages.mjs <expo export 폴더>  (public/의 help.css가 옮겨진 폴더)');
    process.exit(1);
  }
  for (const id of Object.keys(LEGAL_DOCS)) {
    fs.writeFileSync(path.join(out, `${id}.html`), legalPage(id));
    fs.mkdirSync(path.join(out, id), { recursive: true });
    fs.writeFileSync(path.join(out, id, 'next.html'), legalPage(id, 'next'));
    fs.mkdirSync(path.join(out, '_inforce'), { recursive: true });
    fs.writeFileSync(path.join(out, '_inforce', `${id}.html`), legalPage(id, 'inforce'));
    console.log(`${id}.html, ${id}/next.html, _inforce/${id}.html`);
  }
}
