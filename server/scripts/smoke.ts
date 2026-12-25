/**
 * 하루던전 API 스모크 테스트.
 *
 * 실제 dev DB나 Claude API를 절대 건드리지 않는다:
 * - LLM_PROVIDER=mock 강제
 * - DATABASE_URL은 os.tmpdir() 아래 매번 새로 만드는 임시 sqlite 파일
 * - 임시 JWT_SECRET, NODE_ENV=test
 *
 * env를 읽는 src 모듈들은 process.env를 세팅한 "뒤"에 동적 import 해야 하므로
 * 파일 최상단에서 정적 import를 쓰지 않는다.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const tmpDbPath = path.join(os.tmpdir(), `haru-dungeon-smoke-${runId}.sqlite`);

process.env.LLM_PROVIDER = 'mock';
process.env.DATABASE_URL = `file:${tmpDbPath}`;
process.env.JWT_SECRET = 'smoke-test-secret';
process.env.NODE_ENV = 'test';
process.env.CORS_ORIGIN = '*';
delete process.env.ANTHROPIC_API_KEY;
// 스모크는 과금 없음 — OpenAI·Jev 능력치 결정도 끈다.
// 키는 지우지 않고 빈 값으로 둔다: dotenv는 없는 변수만 채우므로, 지우면 server/.env의 키가 다시 들어온다.
process.env.JEV_PROVIDER = 'off';
process.env.STAT_DECIDER = 'keyword';
process.env.OPENAI_API_KEY = '';
process.env.TREG_TOKEN = '';
process.env.OPENROUTER_API_KEY = '';

type StepResult = { name: string; ok: boolean; detail?: string };
const results: StepResult[] = [];

function record(name: string, ok: boolean, detail?: string) {
  results.push({ name, ok, detail });
  const tag = ok ? '[PASS]' : '[FAIL]';
  console.log(`${tag} ${name}${detail ? ` — ${detail}` : ''}`);
}

function assert(name: string, condition: boolean, detail?: string) {
  record(name, condition, detail);
  if (!condition) throw new Error(`스모크 테스트 실패: ${name}${detail ? ` (${detail})` : ''}`);
}

async function main() {
  const { serve } = await import('@hono/node-server');
  const { createApp } = await import('../src/app.js');
  const { createDb, runMigrations } = await import('../src/db/index.js');
  const { ensureCatalog } = await import('../src/game/starter.js');
  const { MockAdventureProvider } = await import('../src/llm/mockProvider.js');

  const { db } = createDb(process.env.DATABASE_URL!);
  runMigrations(db);
  await ensureCatalog(db);

  const app = createApp({
    db,
    jwtSecret: process.env.JWT_SECRET!,
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
  });

  const { server, port } = await new Promise<{ server: import('node:net').Server; port: number }>(
    (resolve) => {
      const s = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, (info) => {
        resolve({ server: s, port: info.port });
      });
    },
  );
  const base = `http://127.0.0.1:${port}`;

  async function req(pathname: string, init: RequestInit = {}) {
    const res = await fetch(`${base}${pathname}`, init);
    const text = await res.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: res.status, body };
  }

  const MARKER = 'SMOKE_RAW_MARKER_회사기밀';

  try {
    // 1) health
    {
      const { status, body } = await req('/health');
      assert('GET /health', status === 200 && body.ok === true);
    }

    // 2) 익명 인증
    let token: string;
    {
      const { status, body } = await req('/auth/anonymous', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceName: 'smoke-device', ageBand: 'adult' }),
      });
      assert('POST /auth/anonymous', status === 201 && !!body.token);
      token = body.token;
    }

    const authed = (pathname: string, init: RequestInit = {}) =>
      req(pathname, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init.headers ?? {}),
        },
      });

    // 3) /me
    {
      const { status, body } = await authed('/me');
      assert('GET /me', status === 200 && !!body.profile);
    }

    // 4) entries with marker
    {
      const { status } = await authed('/entries', {
        method: 'POST',
        body: JSON.stringify({ rawText: `오늘은 ${MARKER} 관련 회의를 했다`, date: '2026-07-05' }),
      });
      assert('POST /entries', status === 201);
    }

    // 5) 모험 생성 #1 (마커 포함)
    let adventure1: any;
    {
      const { status, body } = await authed('/adventures/generate', {
        method: 'POST',
        body: JSON.stringify({ rawText: `${MARKER} 관련해서 야근했다`, date: '2026-07-05' }),
      });
      assert(
        'POST /adventures/generate (#1)',
        status === 201 &&
          typeof body.adventure?.title === 'string' &&
          Array.isArray(body.adventure?.narrative) &&
          Array.isArray(body.adventure?.statDeltas) &&
          Array.isArray(body.adventure?.loot) &&
          typeof body.adventure?.titleBadge === 'string',
      );
      adventure1 = body.adventure;
    }

    // 6) save 1회, 2회
    {
      const save1 = await authed(`/adventures/${adventure1.id}/save`, { method: 'POST' });
      assert('POST /adventures/:id/save (최초)', save1.status === 200 && !!save1.body.profileDelta);

      const save2 = await authed(`/adventures/${adventure1.id}/save`, { method: 'POST' });
      assert('POST /adventures/:id/save (중복)', save2.status === 200 && save2.body.profileDelta === null);
    }

    // 7) xp 기록 후 공유 — 두 번째 모험 생성해서 공유
    const beforeShareMe = await authed('/me');
    const xpBeforeShare: number = beforeShareMe.body.profile.xp;

    let adventure2: any;
    {
      // 앱처럼 early로 — mock이면 기다릴 것이 없어 첫 응답에 다 실린다
      const { status, body } = await authed('/adventures/generate', {
        method: 'POST',
        body: JSON.stringify({ rawText: '친구랑 카페 갔어요', date: '2026-07-05', early: true }),
      });
      assert('POST /adventures/generate (#2, early)', status === 201 && body.adventure?.pending === undefined);
      adventure2 = body.adventure;

      const waited = await authed(`/adventures/${adventure2.id}/wait?pending=stats,story&timeoutMs=5000`);
      assert(
        'GET /adventures/:id/wait — 다 채워졌으면 바로 준다',
        waited.status === 200 && waited.body.adventure?.title === adventure2.title && !waited.body.adventure?.pending,
      );
    }

    const beforeFeed = await authed('/feed');
    const feedCountBefore: number = beforeFeed.body.posts.length;

    {
      const share1 = await authed(`/adventures/${adventure2.id}/share`, { method: 'POST' });
      assert('POST /adventures/:id/share (최초)', share1.status === 200 && !!share1.body.post);

      const share2 = await authed(`/adventures/${adventure2.id}/share`, { method: 'POST' });
      assert(
        'POST /adventures/:id/share (중복 — post는 그대로, 신규 보상 없음)',
        share2.status === 200 && !!share2.body.post,
      );

      const afterFeed = await authed('/feed');
      assert(
        '피드 포스트 개수가 중복 공유로 늘어나지 않는다',
        afterFeed.body.posts.length === feedCountBefore + 1,
        `before=${feedCountBefore}, after=${afterFeed.body.posts.length}`,
      );

      const afterMe = await authed('/me');
      assert(
        '중복 공유로 xp가 추가되지 않는다',
        afterMe.body.profile.xp === xpBeforeShare + adventure2.xpGained,
        `xpBeforeShare=${xpBeforeShare}, xpGained=${adventure2.xpGained}, afterXp=${afterMe.body.profile.xp}`,
      );
    }

    // 8) 피드 검증 — rawText/마커 노출 금지
    {
      const { status, body } = await authed('/feed');
      assert('GET /feed', status === 200 && body.posts.length > 0);
      const top = body.posts[0];
      assert('피드 최상단이 우리가 만든 포스트다', top.adventureTitle === adventure2.title);

      const feedJson = JSON.stringify(body);
      assert('피드 응답에 rawText 문자열이 없다', !feedJson.includes('rawText'));
      assert('피드 응답에 마커 문자열이 없다', !feedJson.includes(MARKER));
    }

    // 9) 리액션
    {
      const postId = (await authed('/feed')).body.posts[0].id;
      for (const type of ['blessing', 'potion', 'cheer'] as const) {
        const before = await authed('/feed');
        const beforePost = before.body.posts.find((p: any) => p.id === postId);
        const beforeCount = beforePost.reactions.find((r: any) => r.type === type)?.count ?? 0;

        const { status, body } = await authed(`/feed/${postId}/reactions`, {
          method: 'POST',
          body: JSON.stringify({ type }),
        });
        const afterCount = body.post.reactions.find((r: any) => r.type === type)?.count ?? 0;
        assert(`POST /feed/:postId/reactions (${type})`, status === 200 && afterCount === beforeCount + 1);
      }
    }

    // 10) 캐릭터
    {
      const { status, body } = await authed('/character');
      assert(
        'GET /character — Lv 1 새 계정에서 경험치가 쌓였다',
        status === 200 && (body.profile.level > 1 || body.profile.xp > 0),
        `level=${body.profile.level}, xp=${body.profile.xp}`,
      );
    }

    // 10-1) 튜토리얼 — 기록을 만들었으니 record는 서버가 적었고, 앱이 보낸 단계가 더해진다
    {
      const { status, body } = await authed('/me/tutorial', { method: 'POST', body: JSON.stringify({ step: 'plan' }) });
      assert(
        'POST /me/tutorial — record(서버) + plan(앱)',
        status === 200 && !!body.tutorial?.steps?.record && !!body.tutorial?.steps?.plan && body.tutorial.completedAt === null,
        JSON.stringify(body.tutorial?.steps),
      );
    }

    // 11) 인벤토리
    {
      const { status, body } = await authed('/inventory');
      assert('GET /inventory — items 비어있지 않음', status === 200 && body.items.length > 0);
    }

    // 12) 광장 사용자 글 — 쓰기·목록, 연락 방법은 연락하기로만, 보상 없음
    {
      const xpBefore = (await authed('/me')).body.profile.xp;
      await authed('/plaza/me', { method: 'PUT', body: JSON.stringify({ region: '서울 마포구' }) });
      const d = new Date(Date.now() + 3 * 86_400_000);
      const startsAt = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T19:30`;
      const { status, body } = await authed('/plaza/posts', {
        method: 'POST',
        body: JSON.stringify({
          hobbyId: 'running',
          region: '서울 마포구',
          title: '스모크 나이트런',
          body: '천천히 7km 달려요',
          contact: 'smoke-contact-marker',
          detail: { kind: 'meetup', startsAt, online: false },
        }),
      });
      assert('POST /plaza/posts', status === 201 && body.post?.state === 'open', JSON.stringify(body.error ?? ''));
      const feed = await authed('/plaza/feed');
      assert('GET /plaza/feed — 새 글이 보이고 연락 방법은 없다', feed.body.posts.some((p: any) => p.id === body.post?.id) && !JSON.stringify(feed.body).includes('smoke-contact-marker'));
      const contact = await authed(`/plaza/posts/${body.post?.id}/contact`, { method: 'POST' });
      assert('POST /plaza/posts/:id/contact', contact.body.contact === 'smoke-contact-marker');
      assert('광장 글은 경험치를 주지 않는다', (await authed('/me')).body.profile.xp === xpBefore);
    }

    // 13) 숙련도 — 취미 기록은 숙련도를 기르고, 일상 기록은 기르지 않는다. 원문은 실리지 않는다
    {
      const run = await authed('/adventures/generate', {
        method: 'POST',
        body: JSON.stringify({ rawText: '스모크 강변 5km 뛰었다', early: true }),
      });
      const gains = run.body.adventure?.skillGains ?? [];
      assert('기록 생성 — skillGains에 러닝', gains.some((g: any) => g.hobbyId === 'running' && g.xp > 0));
      await authed(`/adventures/${run.body.adventure?.id}/save`, { method: 'POST' });
      const daily = await authed('/adventures/generate', { method: 'POST', body: JSON.stringify({ rawText: '출근하고 회의' }) });
      const me = await authed('/me');
      const skills = me.body.profile.skills ?? [];
      assert(
        'GET /me — profile.skills에 러닝, 일상 기록은 숙련도 없음, 원문 없음',
        skills.some((s: any) => s.hobbyId === 'running' && s.level >= 1) &&
          (daily.body.adventure?.skillGains ?? []).length === 0 &&
          !JSON.stringify(skills).includes('스모크'),
      );
    }

    console.log('\n스모크 테스트 요약:');
    for (const r of results) {
      console.log(`  ${r.ok ? '✅' : '❌'} ${r.name}`);
    }
    console.log(`\n총 ${results.length}개 중 ${results.filter((r) => r.ok).length}개 통과`);

    server.close();
    cleanupTmpFiles();
    process.exit(0);
  } catch (error) {
    console.error('\n스모크 테스트 실패:', error instanceof Error ? error.message : error);
    server.close();
    cleanupTmpFiles();
    process.exit(1);
  }
}

function cleanupTmpFiles() {
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${tmpDbPath}${suffix}`;
    if (fs.existsSync(p)) fs.rmSync(p, { force: true });
  }
}

main();
