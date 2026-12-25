import 'dotenv/config';

import { runPlazaAdmin } from '../src/plaza/adminCli.js';

/**
 * 광장 운영자 명령 — 신고를 보고 처리한다. 서버의 /admin/plaza API를 부른다.
 *
 *   npm run plaza:admin -- queue
 *
 * 명령은 인자 없이 부르면 나온다 (src/plaza/adminCli.ts). 운영 서버에서 쓰는 법은 docs/OPERATIONS.md.
 * 환경변수: ADMIN_TOKEN(서버와 같은 값), PLAZA_API_URL(기본 http://localhost:$PORT, PORT 기본 8787).
 */

const base = process.env.PLAZA_API_URL ?? `http://localhost:${process.env.PORT ?? 8787}`;
const token = process.env.ADMIN_TOKEN;

if (!token) {
  console.error('ADMIN_TOKEN이 없어요 (server/.env).');
  process.exit(1);
}

const { ok, text, photo } = await runPlazaAdmin(process.argv.slice(2), {
  call: async (method, path, body) => {
    const res = await fetch(`${base}/admin/plaza${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const image = res.headers.get('Content-Type')?.startsWith('image/');
    return { status: res.status, data: image ? new Uint8Array(await res.arrayBuffer()) : await res.json().catch(() => null) };
  },
});
process.exitCode = ok ? 0 : 1;
if (!photo) {
  (ok ? console.log : console.error)(text);
} else if (process.stdout.isTTY) {
  console.error('사진은 글자로 찍을 수 없어요. 파일이나 뷰어로 받아 주세요 (docs/OPERATIONS.md "운영자 (광장 검수)").');
  process.exitCode = 1;
} else {
  process.stdout.write(photo);
}
