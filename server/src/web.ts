import { Hono, type Context } from 'hono';
import { compress } from 'hono/compress';
import { secureHeaders } from 'hono/secure-headers';
import fs from 'node:fs';
import path from 'node:path';

import { koreanDay, NEW_TERMS_DAY, type NewTerms, newTermsAt } from '../../packages/shared/src/newTerms.js';
import type { AppLinks } from './appLinks.js';
import { errorTrace } from './ops/safeLog.js';

/**
 * 운영 한 주소 (WEB_DIR을 줄 때만, docs/OPERATIONS.md): 웹 정적 빌드(`npx expo export --platform web`)는 `/`, API는 `/api`.
 * 같은 주소라 CORS가 필요 없고, 웹 로그인 토큰(localStorage)도 그 주소 하나에 묶인다.
 *
 * - 빌드 폴더는 서버를 켤 때 한 번 읽는다(파일 목록·화면 표·version.json). 배포는 새 폴더를 만들고 서버를 다시 켜므로,
 *   켜진 서버는 자기 빌드만 낸다 — /version.json이 새 커밋이면 새 서버가 새 빌드로 뜬 것이다.
 * - 화면 HTML·manifest처럼 이름이 그대로인 파일은 no-cache(열 때마다 새 버전 확인), 이름에 해시가 붙은
 *   `_expo/static`·`assets`는 1년 immutable.
 * - 운영자 API(/api/admin)는 프록시(Cloudflare 터널)를 거친 요청이면 없는 것처럼 404 —
 *   운영자 토큰은 서버 안에서만 쓴다(컨테이너 안에서 node dist/plaza-admin.js, docs/OPERATIONS.md).
 * - /deploy-status.json: 배포 스크립트가 쓰는 상태 파일(DEPLOY_STATUS_FILE)을 부를 때마다 읽어 낸다 — 지금 도는 커밋,
 *   마지막 배포 시도와 실패 단계, 마지막 백업 때. 경로·비밀값은 넣지 않는다(scripts/deploy/deploy.sh).
 * - /.well-known/…: 초대 링크를 설치된 앱으로 여는 확인 파일 (appLinks.ts). 설정이 없으면 404.
 */

export interface WebBuild {
  /** 빌드 폴더의 실제 경로 (심볼릭 링크를 푼 것) */
  root: string;
  /** 낼 수 있는 파일의 주소 경로 ('/_expo/static/js/web/entry-….js', '/index.html' …) */
  files: ReadonlySet<string>;
  /** 화면 주소 → HTML 파일. 고정 주소가 앞, `[id]` 같은 동적 주소가 뒤 */
  pages: readonly WebPage[];
  /** 없는 주소에 낼 HTML ('/+not-found.html'), 없으면 null */
  notFound: string | null;
  /** 켤 때 읽은 version.json 본문 (배포 스크립트가 쓴다), 없으면 null */
  version: string | null;
}

interface WebPage {
  pattern: RegExp;
  file: string;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const IMMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDATE = 'no-cache';

/** 앱 밖 처리방침·약관과 바뀔 전문 (scripts/pwa/legal-pages.mjs). 시행 뒤의 전문은 주소로 바로 열리지 않는 _inforce/에 있다 */
const LEGAL_PAGE = /^\/(privacy|terms)(\/next)?\.html$/;

/** 이 요청이 프록시를 거쳐 왔나 (터널·serve가 붙이는 머리글) — 맥 안에서 곧장 부른 요청에는 없다 */
const PROXY_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'cf-connecting-ip', 'cf-ray', 'tailscale-user-login'];

export function loadWebBuild(dir: string): WebBuild {
  const root = fs.realpathSync(dir);
  const files = new Set<string>();
  const walk = (rel: string) => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) files.add(`/${child}`);
    }
  };
  walk('');
  const pages = [...files]
    .filter((f) => f.endsWith('.html') && !f.split('/').some((s) => s.startsWith('(') || s.startsWith('_') || s.startsWith('+')))
    .map((file) => ({ file, ...pagePattern(file) }))
    .sort((a, b) => a.dynamic - b.dynamic || b.file.length - a.file.length)
    .map(({ file, pattern }) => ({ file, pattern }));
  const versionFile = path.join(root, 'version.json');
  return {
    root,
    files,
    pages,
    notFound: files.has('/+not-found.html') ? '/+not-found.html' : null,
    version: fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8') : null,
  };
}

/** '/adventure/[id].html' → /^\/adventure\/[^/]+$/ (동적 칸 1). '/index.html' → '/' */
function pagePattern(file: string): { pattern: RegExp; dynamic: number } {
  const segments = file.replace(/\.html$/, '').split('/').slice(1);
  if (segments.at(-1) === 'index') segments.pop();
  let dynamic = 0;
  const parts = segments.map((s) => {
    if (/^\[\.\.\.[^\]]+\]$/.test(s)) {
      dynamic += 100;
      return '.+';
    }
    if (/^\[[^\]]+\]$/.test(s)) {
      dynamic += 1;
      return '[^/]+';
    }
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return { pattern: new RegExp(`^/${parts.join('/')}/?$`), dynamic };
}

/** 주소 경로 → 낼 파일 (없으면 null) */
export function resolveWebPath(build: WebBuild, urlPath: string): string | null {
  if (build.files.has(urlPath) && !urlPath.endsWith('.html')) return urlPath;
  const page = build.pages.find((p) => p.pattern.test(urlPath));
  return page?.file ?? null;
}

type FetchHandler = (request: Request, env?: unknown) => Response | Promise<Response>;

/**
 * 웹 빌드 + /api 아래 API 하나의 주소. deployStatusFile을 주면 /deploy-status.json으로 그 파일을 낸다.
 * newTerms(바뀐 약관의 시행일과 시행 여부, 서버 시계)로 /privacy·/terms를 고른다 — 앞에는 지금 전문과 안내, 뒤에는 바뀐 전문
 */
export function createSite(
  api: { fetch: FetchHandler },
  build: WebBuild,
  deployStatusFile?: string,
  links?: AppLinks,
  newTerms: () => NewTerms = () => newTermsAt(Date.now()),
) {
  const site = new Hono();
  site.use('*', secureHeaders());
  site.onError((error, c) => {
    console.error(`[web] ${errorTrace(error)}`);
    return c.text('Internal Server Error', 500);
  });

  site.use('/api/admin/*', async (c, next) => {
    if (PROXY_HEADERS.some((h) => c.req.header(h) !== undefined)) {
      return c.json({ error: { code: 'not_found', message: '요청한 경로를 찾을 수 없어요.' } }, 404);
    }
    await next();
  });
  site.mount('/api', api.fetch);

  site.get('/version.json', (c) => {
    c.header('Cache-Control', 'no-store');
    return build.version ? c.body(build.version, 200, { 'Content-Type': TYPES['.json'] }) : c.notFound();
  });

  site.get('/deploy-status.json', async (c) => {
    c.header('Cache-Control', 'no-store');
    const text = deployStatusFile ? await fs.promises.readFile(deployStatusFile, 'utf8').catch(() => null) : null;
    return text ? c.body(text, 200, { 'Content-Type': TYPES['.json'] }) : c.notFound();
  });

  const wellKnown = (body: object | null | undefined) => (c: Context) => {
    c.header('Cache-Control', 'no-store');
    return body ? c.json(body) : c.text('Not Found', 404);
  };
  site.get('/.well-known/apple-app-site-association', wellKnown(links?.apple));
  site.get('/.well-known/assetlinks.json', wellKnown(links?.android));

  site.use('*', compress());
  site.on(['GET', 'HEAD'], '*', (c) => serveFile(c, build, newTerms));
  site.all('*', (c) => c.text('Method Not Allowed', 405));
  return site;
}

async function serveFile(c: Context, build: WebBuild, newTerms: () => NewTerms) {
  let urlPath: string;
  try {
    urlPath = decodeURIComponent(c.req.path);
  } catch {
    urlPath = '';
  }
  let file = resolveWebPath(build, urlPath);
  let status: 200 | 404 = 200;
  if (!file) {
    if (!build.notFound) return c.text('Not Found', 404);
    file = build.notFound;
    status = 404;
  }
  const legal = LEGAL_PAGE.exec(file);
  const terms = legal && newTerms();
  if (legal && terms?.inForce) {
    if (legal[2]) return c.redirect(`/${legal[1]}`, 302);
    if (build.files.has(`/_inforce${file}`)) file = `/_inforce${file}`;
  }
  const body = await fs.promises.readFile(path.join(build.root, file));
  const hashed = file.startsWith('/_expo/static/') || file.startsWith('/assets/');
  // 빌드 때 박힌 시행일을 미룬 날로 바꿔 낸다
  const moved = terms && terms.day !== NEW_TERMS_DAY ? koreanDay(terms.day) : null;
  return c.body(moved ? body.toString('utf8').replaceAll(koreanDay(NEW_TERMS_DAY), moved) : body, status, {
    'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': hashed ? IMMUTABLE : REVALIDATE,
  });
}
