import { PLAZA_KIND_LABEL, PLAZA_REPORT_LABEL, type PlazaKind, type PlazaReportReason } from '../../../packages/shared/src/index.js';
import type { ModerationAction, ModerationTarget } from './moderation.js';

/**
 * 운영자 명령 (scripts/plaza-admin.ts, 쓰는 법은 docs/OPERATIONS.md "운영자 (광장 검수)").
 * 서버를 부르는 일은 call로 받아서, 시험이 진짜 라우트에 그대로 돌려 본다.
 */

export const PLAZA_ADMIN_USAGE = `처리할 것 보기
  queue                                 신고된 글·사람·광고, 확인 전 사진 (오래 기다린 것부터)
  log [몇 줄]                           처리한 기록
  show <글>                             글 하나 전부
글
  hide <글>                             내림
  restore <글>                          되돌림 (다시 보이게)
  clear <글>                            문제없음 (보이는 글의 신고 닫기)
  delete <글>                           지움 (사진 파일까지, 되돌릴 수 없음)
사진
  photo-ok <사진> [사진…]               남에게 보이게
  photo-no <사진> [사진…]               사진만 내림 (파일을 지움, 되돌릴 수 없음)
사람
  person <사용자>                       이 사람이 받은 신고
  suspend <사용자> [일수] [까닭]        정지 (기본 7일)
  unsuspend <사용자>                    정지 풀기
  person-clear <사용자>                 문제없음
광고
  ad-hide <광고> · ad-restore <광고> · ad-clear <광고>   내림 · 되돌림 · 문제없음`;

export interface PlazaAdminDeps {
  /** /admin/plaza 아래 경로를 부른다 */
  call: (method: string, path: string, body?: unknown) => Promise<{ status: number; data: unknown }>;
  /** 사진 주소를 브라우저에서 열 수 있게 앞을 붙인다 */
  link: (path: string) => string;
  now?: () => number;
}

interface Report {
  reason: string;
  createdAt: string;
  resolvedAt: string | null;
  resolution: ModerationAction | null;
}
interface AdminPost {
  id: string;
  kind: PlazaKind;
  title: string;
  body: string;
  contact: string;
  authorId: string;
  authorSuspended: boolean;
  moderation: string;
  hiddenReason: string | null;
  editedAfterReport: boolean;
  photos: { id: string; review: string; path: string | null }[];
  reports: Report[];
  waitingSince?: string;
}
interface AdminPerson {
  userId: string;
  suspendedUntil: string | null;
  reportedBy: number;
  reports: (Report & { postId: string; postTitle: string })[];
  waitingSince?: string;
}
interface AdminAd {
  id: string;
  advertiser: string;
  title: string;
  url: string | null;
  active: boolean;
  reports: Report[];
  waitingSince?: string;
}
interface LogRow {
  target: ModerationTarget;
  targetId: string;
  action: ModerationAction;
  reports: number;
  createdAt: string;
}

const TARGET: Record<ModerationTarget, string> = { post: '글', person: '사람', ad: '광고', photo: '사진' };
const ACTION: Record<ModerationAction, string> = {
  hide: '내림',
  restore: '되돌림',
  clear: '문제없음',
  delete: '지움',
  suspend: '정지',
  unsuspend: '정지 풀기',
  approve: '보이게',
  reject: '내림',
};
const REVIEW: Record<string, string> = { pending: '확인 전', approved: '보이는 중', rejected: '내림' };

/** 남이 쓴 글을 터미널에 찍는다 — 화면을 바꾸는 제어 문자를 지우고 한 줄로 */
const oneLine = (text: string) => text.replace(/[\p{C}\s]+/gu, ' ').trim();
const kst = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);

function waited(since: string, now: number): string {
  const min = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (min < 60) return `${min}분`;
  return min < 48 * 60 ? `${Math.floor(min / 60)}시간` : `${Math.floor(min / 1440)}일`;
}

function reasons(reports: Report[], reportedBy?: number): string {
  const open = reports.filter((r) => !r.resolvedAt);
  if (open.length === 0) return '열린 신고 없음';
  const counts = new Map<string, number>();
  for (const { reason } of open) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  const each = [...counts].map(([reason, n]) => `${PLAZA_REPORT_LABEL[reason as PlazaReportReason] ?? reason}${n > 1 ? ` ×${n}` : ''}`);
  return `신고 ${open.length}건${reportedBy ? ` (${reportedBy}명)` : ''}: ${each.join(', ')}`;
}

const heading = (kind: string, id: string, title: string, since: string | undefined, now: number) =>
  `[${kind}] ${oneLine(title)}${since ? `  (${waited(since, now)}째 기다림)` : ''}\n  id ${id}`;

function postText(post: AdminPost, { link, now }: Required<PlazaAdminDeps>, full = false): string {
  const state =
    post.moderation === 'removed'
      ? '지움'
      : post.moderation === 'visible'
        ? '보이는 중'
        : post.hiddenReason === 'reports'
          ? '신고가 쌓여 숨음'
          : '내림';
  const body = oneLine(post.body);
  return [
    heading(`글·${PLAZA_KIND_LABEL[post.kind]}`, post.id, post.title, post.waitingSince, now()),
    `  ${state} · ${reasons(post.reports)}${post.editedAfterReport ? ' · 신고한 뒤에 고친 글' : ''}`,
    `  본문 ${full || body.length <= 160 ? body : `${body.slice(0, 160)}…`}`,
    `  연락 ${oneLine(post.contact)}`,
    `  쓴 사람 ${post.authorId}${post.authorSuspended ? ' (정지 중)' : ''}`,
    ...post.photos.map((p) => `  사진 ${REVIEW[p.review] ?? p.review} ${p.id}${p.path ? `\n    ${link(p.path)}` : ''}`),
    ...(full ? doneReports(post.reports) : []),
  ].join('\n');
}

const doneReports = (reports: Report[]) =>
  reports
    .filter((r) => r.resolvedAt)
    .map((r) => `  처리한 신고 ${kst(r.resolvedAt!)} ${r.resolution ? ACTION[r.resolution] : '처리'} — ${PLAZA_REPORT_LABEL[r.reason as PlazaReportReason] ?? r.reason}`);

function personText(person: AdminPerson, now: number, full = false): string {
  const open = person.reports.filter((r) => !r.resolvedAt);
  const posts = new Map((full ? person.reports : open).map((r) => [r.postId, r.postTitle]));
  return [
    heading('사람', person.userId, '광장 글을 쓴 사람', person.waitingSince, now),
    `  ${person.suspendedUntil ? `${kst(person.suspendedUntil)}까지 정지` : '정지 아님'} · ${reasons(person.reports, person.reportedBy)}`,
    ...[...posts].map(([id, title]) => `  신고한 자리 ${oneLine(title)}  (글 ${id})`),
    ...(full ? doneReports(person.reports) : []),
  ].join('\n');
}

const adText = (ad: AdminAd, now: number) =>
  [
    heading('광고', ad.id, `${ad.advertiser} — ${ad.title}`, ad.waitingSince, now),
    `  ${ad.active ? '켜져 있음' : '내림'} · ${reasons(ad.reports)}`,
    `  주소 ${ad.url ? oneLine(ad.url) : '없음 (내보내지 않음)'}`,
  ].join('\n');

/** 명령 하나를 하고 찍을 글을 돌려준다. ok가 false면 실패 */
export async function runPlazaAdmin(argv: readonly string[], deps: PlazaAdminDeps): Promise<{ ok: boolean; text: string }> {
  const env = { now: Date.now, ...deps };
  const [command, id, ...rest] = argv;

  const send = async (method: string, path: string, show: (data: never) => string, body?: unknown) => {
    const { status, data } = await env.call(method, path, body);
    if (status >= 300) {
      const message = (data as { error?: { message?: string } } | null)?.error?.message;
      return { ok: false, text: `${status} ${message ?? JSON.stringify(data)}` };
    }
    return { ok: true, text: show(data as never) };
  };
  const post = (method: string, path: string) =>
    send(method, path, ({ post }: { post: AdminPost }) => postText(post, env, true));
  const person = (method: string, path: string) =>
    send(method, path, ({ person }: { person: AdminPerson }) => personText(person, env.now(), true));

  if (command === 'queue') {
    return send('GET', '/queue', ({ posts, people, ads }: { posts: AdminPost[]; people: AdminPerson[]; ads: AdminAd[] }) => {
      if (posts.length + people.length + ads.length === 0) return '처리할 것이 없어요.';
      return [
        `글 ${posts.length} · 사람 ${people.length} · 광고 ${ads.length}`,
        ...posts.map((p) => postText(p, env)),
        ...people.map((p) => personText(p, env.now())),
        ...ads.map((a) => adText(a, env.now())),
      ].join('\n\n');
    });
  }
  if (command === 'log') {
    return send('GET', `/log${id ? `?limit=${encodeURIComponent(id)}` : ''}`, ({ actions }: { actions: LogRow[] }) =>
      actions.length === 0
        ? '처리한 기록이 없어요.'
        : actions
            .map((a) => `${kst(a.createdAt)}  ${TARGET[a.target]} ${ACTION[a.action]}${a.reports ? ` (신고 ${a.reports}건)` : ''}  ${a.targetId}`)
            .join('\n'),
    );
  }

  if (!command || !id) return { ok: false, text: PLAZA_ADMIN_USAGE };
  const target = encodeURIComponent(id);
  switch (command) {
    case 'show':
      return post('GET', `/posts/${target}`);
    case 'hide':
    case 'restore':
    case 'clear':
      return post('POST', `/posts/${target}/${command}`);
    case 'delete':
      return send('DELETE', `/posts/${target}`, () => `지웠어요. ${id}`);
    case 'photo-ok':
    case 'photo-no': {
      const action = command === 'photo-ok' ? 'approve' : 'reject';
      const results = [];
      for (const photo of [id, ...rest]) {
        results.push(
          await send('POST', `/photos/${encodeURIComponent(photo)}/${action}`, () => `사진 ${ACTION[action]}`).then((r) => ({
            ok: r.ok,
            text: `${r.text}  ${photo}`,
          })),
        );
      }
      return { ok: results.every((r) => r.ok), text: results.map((r) => r.text).join('\n') };
    }
    case 'person':
      return person('GET', `/users/${target}`);
    case 'person-clear':
      return person('POST', `/users/${target}/clear`);
    case 'suspend':
      return send(
        'POST',
        `/users/${target}/suspend`,
        ({ suspendedUntil }: { suspendedUntil: string }) => `${kst(suspendedUntil)}까지 정지했어요. ${id}`,
        { days: rest[0] ? Number(rest[0]) : undefined, reason: rest.slice(1).join(' ') },
      );
    case 'unsuspend':
      return send('POST', `/users/${target}/unsuspend`, () => `정지를 풀었어요. ${id}`);
    case 'ad-hide':
    case 'ad-restore':
    case 'ad-clear':
      return send('POST', `/ads/${target}/${command.slice(3)}`, ({ ad }: { ad: AdminAd }) => adText(ad, env.now()));
    default:
      return { ok: false, text: PLAZA_ADMIN_USAGE };
  }
}
