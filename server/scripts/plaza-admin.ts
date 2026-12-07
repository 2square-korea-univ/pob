import 'dotenv/config';

/**
 * 광장 운영자 검수 — 화면이 생기기 전까지 쓰는 짧은 스크립트. 서버의 /admin/plaza API를 부른다.
 *
 *   npm run plaza:admin -- queue                       숨겨진 글(신고 3건·운영자 숨김) 대기열
 *   npm run plaza:admin -- show <글 id>
 *   npm run plaza:admin -- hide <글 id>
 *   npm run plaza:admin -- restore <글 id>             다시 보이게 (지금까지의 신고는 검토 끝)
 *   npm run plaza:admin -- delete <글 id>              지우기 (사진 파일도)
 *   npm run plaza:admin -- suspend <사용자 id> [일수] [까닭]
 *   npm run plaza:admin -- unsuspend <사용자 id>
 *
 * 환경변수: ADMIN_TOKEN(서버와 같은 값), PLAZA_API_URL(기본 http://localhost:$PORT, PORT 기본 8787).
 */

const base = process.env.PLAZA_API_URL ?? `http://localhost:${process.env.PORT ?? 8787}`;
const token = process.env.ADMIN_TOKEN;

const USAGE = 'queue | show <id> | hide <id> | restore <id> | delete <id> | suspend <userId> [days] [reason] | unsuspend <userId>';

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/admin/plaza${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json()) as unknown;
  if (!res.ok) {
    console.error(`${res.status}`, JSON.stringify(data));
    process.exit(1);
  }
  return data;
}

interface QueuePost {
  id: string;
  kind: string;
  title: string;
  body: string;
  authorId: string;
  hiddenReason: string | null;
  hiddenAt: string | null;
  reports: { reason: string; resolvedAt: string | null }[];
}

async function main() {
  if (!token) {
    console.error('ADMIN_TOKEN이 없어요 (server/.env).');
    process.exit(1);
  }
  const [command, id, ...rest] = process.argv.slice(2);
  switch (command) {
    case 'queue': {
      const { posts } = (await call('GET', '/queue')) as { posts: QueuePost[] };
      if (posts.length === 0) console.log('검토할 글이 없어요.');
      for (const p of posts) {
        const reasons = p.reports.filter((r) => !r.resolvedAt).map((r) => r.reason);
        console.log(`${p.id}  [${p.kind}] ${p.title}`);
        console.log(`  숨김: ${p.hiddenReason} ${p.hiddenAt ?? ''}  신고: ${reasons.join(', ') || '-'}  쓴 사람: ${p.authorId}`);
        console.log(`  ${p.body.replace(/\s+/g, ' ').slice(0, 120)}`);
      }
      return;
    }
    case 'show':
      console.log(JSON.stringify(await call('GET', `/posts/${id}`), null, 2));
      return;
    case 'hide':
    case 'restore':
      console.log(JSON.stringify(await call('POST', `/posts/${id}/${command}`), null, 2));
      return;
    case 'delete':
      console.log(JSON.stringify(await call('DELETE', `/posts/${id}`)));
      return;
    case 'suspend': {
      const days = rest[0] ? Number(rest[0]) : undefined;
      console.log(JSON.stringify(await call('POST', `/users/${id}/suspend`, { days, reason: rest.slice(1).join(' ') })));
      return;
    }
    case 'unsuspend':
      console.log(JSON.stringify(await call('POST', `/users/${id}/unsuspend`)));
      return;
    default:
      console.error(`쓰는 법: npm run plaza:admin -- ${USAGE}`);
      process.exit(1);
  }
}

await main();
