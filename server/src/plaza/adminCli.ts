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
  photo <사진>                          사진 보기 (사진 그대로 나옴 — 파일이나 뷰어로 받는다)
  photo-ok <사진> [사진…]               남에게 보이게
  photo-no <사진> [사진…]               사진만 내림 (파일을 지움, 되돌릴 수 없음). 파일이 남았으면 다시 지움
사람
  person <사용자>                       이 사람이 받은 신고
  suspend <사용자> [일수] [까닭]        정지 (기본 7일)
  unsuspend <사용자>                    정지 풀기
  person-clear <사용자>                 문제없음
광고
  ad-hide <광고> · ad-restore <광고> · ad-clear <광고>   내림 · 되돌림 · 문제없음`;

export interface PlazaAdminDeps {
  /** /admin/plaza 아래 경로를 부른다. 사진이면 data가 바이트다 */
  call: (method: string, path: string, body?: unknown) => Promise<{ status: number; data: unknown }>;
  now?: () => number;
}

export interface PlazaAdminOutput {
  ok: boolean;
  text: string;
  /** 사진 보기일 때만 — text 대신 이것을 내보낸다 */
  photo?: Uint8Array;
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
  photos: { id: string; review: string }[];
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

/** 지웠어야 하는데 남은 사진 파일. 이름(`<사진>.jpg`)에서 사진 번호만 보인다 */
function filesLeftText(files: string[] | null): string {
  if (files === null) return '사진 폴더를 읽지 못해요. 지울 파일이 남았는지 알 수 없어요.';
  return [
    `못 지운 사진 파일 ${files.length}개 — 아무에게도 열리지 않아요. 한 시간마다 다시 지워요. 내린 사진은 photo-no로 지금 다시 지울 수 있어요.`,
    ...files.map((name) => `  ${name.split('.')[0]}`),
  ].join('\n');
}

function postText(post: AdminPost, now: number, full = false): string {
  const state =
    post.moderation === 'removed'
      ? '지움'
      : post.moderation === 'visible'
        ? '보이는 중'
        : post.hiddenReason === 'reports'
          ? '신고가 쌓여 숨음'
          : post.hiddenReason === 'restore'
            ? '백업을 복원해 되살아난 글 — 쓴 사람이 계정을 지웠을 수 있음'
            : '내림';
  const body = oneLine(post.body);
  return [
    heading(`글·${PLAZA_KIND_LABEL[post.kind]}`, post.id, post.title || '(지운 글)', post.waitingSince, now),
    `  ${state} · ${reasons(post.reports)}${post.editedAfterReport ? ' · 신고한 뒤에 고친 글' : ''}`,
    // 지운 글은 쓴 내용이 비어 있다 (db/ownerless.ts)
    ...(body ? [`  본문 ${full || body.length <= 160 ? body : `${body.slice(0, 160)}…`}`, `  연락 ${oneLine(post.contact)}`] : []),
    `  쓴 사람 ${post.authorId}${post.authorSuspended ? ' (정지 중)' : ''}`,
    ...post.photos.map((p) => `  사진 ${REVIEW[p.review] ?? p.review} ${p.id}`),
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
    ...[...posts].map(([id, title]) => `  신고한 자리 ${oneLine(title) || '(지운 글)'}  (글 ${id})`),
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
export async function runPlazaAdmin(argv: readonly string[], deps: PlazaAdminDeps): Promise<PlazaAdminOutput> {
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
    send(method, path, ({ post }: { post: AdminPost }) => postText(post, env.now(), true));
  const person = (method: string, path: string) =>
    send(method, path, ({ person }: { person: AdminPerson }) => personText(person, env.now(), true));

  if (command === 'queue') {
    type Queue = { posts: AdminPost[]; people: AdminPerson[]; ads: AdminAd[]; filesLeft: string[] | null };
    return send('GET', '/queue', ({ posts, people, ads, filesLeft }: Queue) => {
      const left = filesLeft?.length === 0 ? [] : [filesLeftText(filesLeft)];
      if (posts.length + people.length + ads.length === 0) return ['처리할 것이 없어요.', ...left].join('\n\n');
      return [
        `글 ${posts.length} · 사람 ${people.length} · 광고 ${ads.length}`,
        ...left,
        ...posts.map((p) => postText(p, env.now())),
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
      return send('DELETE', `/posts/${target}`, ({ filesLeft }: { filesLeft: number }) =>
        filesLeft > 0 ? `지웠어요. 사진 파일 ${filesLeft}개는 아직 못 지웠어요(열리지는 않아요). 청소가 다시 지워요. ${id}` : `지웠어요. ${id}`,
      );
    case 'photo': {
      const { status, data } = await env.call('GET', `/photos/${target}`);
      if (data instanceof Uint8Array) return { ok: true, text: '', photo: data };
      return { ok: false, text: `${status} ${(data as { error?: { message?: string } } | null)?.error?.message ?? '사진이 아니에요.'}` };
    }
    case 'photo-ok':
    case 'photo-no': {
      const action = command === 'photo-ok' ? 'approve' : 'reject';
      let ok = true;
      const lines: string[] = [];
      for (const photo of [id, ...rest]) {
        const done = await send('POST', `/photos/${encodeURIComponent(photo)}/${action}`, ({ photo: p }: { photo: { fileLeft?: boolean } }) => {
          if (!p.fileLeft) return `사진 ${ACTION[action]}`;
          ok = false;
          return '사진 내림 — 이제 열리지 않아요. 파일은 아직 못 지웠어요. photo-no를 다시 하면 파일만 다시 지워요.';
        });
        ok &&= done.ok;
        lines.push(`${done.text}  ${photo}`);
      }
      return { ok, text: lines.join('\n') };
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
