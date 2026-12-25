import 'dotenv/config';

import { runPlazaAdmin } from '../src/plaza/adminCli.js';

/**
 * 광장 운영자 명령 — 신고를 보고 처리한다. 서버의 /admin/plaza API를 부른다.
 *
 *   npm run plaza:admin -- queue
 *
 * 명령은 인자 없이 부르면 나온다 (src/plaza/adminCli.ts). 운영 서버에서 쓰는 법은 docs/OPERATIONS.md.
 * 환경변수: ADMIN_TOKEN(서버와 같은 값), PLAZA_API_URL(기본 http://localhost:$PORT, PORT 기본 8787),
 * PUBLIC_WEB_URL(있으면 사진 주소를 이 웹의 /api로 — 내 컴퓨터 브라우저에서 열린다. 없으면 PLAZA_API_URL 그대로).
 */

const base = process.env.PLAZA_API_URL ?? `http://localhost:${process.env.PORT ?? 8787}`;
const photoBase = process.env.PUBLIC_WEB_URL ? `${process.env.PUBLIC_WEB_URL.replace(/\/+$/, '')}/api` : base;
const token = process.env.ADMIN_TOKEN;

if (!token) {
  console.error('ADMIN_TOKEN이 없어요 (server/.env).');
  process.exit(1);
}

const { ok, text } = await runPlazaAdmin(process.argv.slice(2), {
  link: (path) => `${photoBase}${path}`,
  call: async (method, path, body) => {
    const res = await fetch(`${base}/admin/plaza${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  },
});
(ok ? console.log : console.error)(text);
if (!process.env.PUBLIC_WEB_URL && text.includes(`${base}/plaza/photos/`)) {
  console.error('\nPUBLIC_WEB_URL이 없어서 위 사진 주소는 서버 안에서만 열려요 (docs/OPERATIONS.md "운영자 (광장 검수)").');
}
process.exitCode = ok ? 0 : 1;
