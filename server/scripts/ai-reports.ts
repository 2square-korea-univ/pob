import 'dotenv/config';

import { AI_REPORT_REASON_TEXT, type AiReportKind, type AiReportReason } from '../../packages/shared/src/aiReport.js';

/**
 * 이상한 AI 결과 알림 보기와 처리 (docs/OPERATIONS.md "이상한 AI 결과 알림"). 서버의 /admin/ai-reports API를 부른다.
 *
 *   npm run ai:reports -- list              아직 보지 않은 알림 (먼저 온 것부터)
 *   npm run ai:reports -- show <알림 id>     글 전부와 그림 주소
 *   npm run ai:reports -- close <알림 id>    그대로 둔다
 *   npm run ai:reports -- remove <알림 id>   그 결과를 내린다. 되돌릴 수 없다
 *
 * 환경변수: ADMIN_TOKEN(서버와 같은 값), AI_REPORTS_API_URL(기본 http://localhost:$PORT, PORT 기본 8787).
 */

const base = process.env.AI_REPORTS_API_URL ?? `http://localhost:${process.env.PORT ?? 8787}`;
const token = process.env.ADMIN_TOKEN;

const USAGE = 'list | show <id> | close <id> | remove <id>';

interface Report {
  id: string;
  kind: AiReportKind;
  reason: AiReportReason;
  status: 'open' | 'closed' | 'removed';
  createdAt: string;
  handledAt: string | null;
  title: string | null;
  /** 보기 전에 사용자가 기록을 지웠거나 캐릭터를 바꿨다 */
  gone: boolean;
}
interface ReportDetail extends Report {
  generatedBy: string | null;
  themeId: string | null;
  content: { title: string; subtitle: string; narrative: string[]; shareCardText: string } | null;
  images: string[];
}

async function call<T>(method: string, path: string): Promise<T> {
  const res = await fetch(`${base}/admin/ai-reports${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
  const data = (await res.json()) as unknown;
  if (!res.ok) {
    console.error(`${res.status}`, JSON.stringify(data));
    process.exit(1);
  }
  return data as T;
}

/** 한국 시각 'yyyy-mm-dd hh:mm' */
const at = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);
const KIND = { story: '이야기', avatar: '캐릭터' } as const;
const STATUS = { open: '아직 안 봄', closed: '그대로 둠', removed: '내림' } as const;
const headline = (r: Report) =>
  `${r.id}  ${KIND[r.kind]}  ${AI_REPORT_REASON_TEXT[r.kind][r.reason] ?? r.reason}  ${at(r.createdAt)}${r.gone ? '  (사용자가 지우거나 바꿔서 볼 수 없음)' : r.title ? `  ${r.title}` : ''}`;

async function main() {
  if (!token) {
    console.error('ADMIN_TOKEN이 없어요 (server/.env).');
    process.exit(1);
  }
  const [command, id] = process.argv.slice(2);
  if (command === 'list') {
    const { reports } = await call<{ reports: Report[] }>('GET', '');
    if (reports.length === 0) console.log('볼 알림이 없어요.');
    for (const r of reports) console.log(headline(r));
  } else if (command === 'show' && id) {
    const { report: r } = await call<{ report: ReportDetail }>('GET', `/${encodeURIComponent(id)}`);
    console.log(headline(r));
    console.log(`상태 ${STATUS[r.status]}${r.handledAt ? ` (${at(r.handledAt)})` : ''}  만든 길 ${r.generatedBy ?? '-'}  테마 ${r.themeId ?? '-'}`);
    if (r.content) console.log(['', r.content.title, r.content.subtitle, '', ...r.content.narrative, '', `공유 문장: ${r.content.shareCardText}`].join('\n'));
    for (const image of r.images) console.log(image);
  } else if ((command === 'close' || command === 'remove') && id) {
    const { report: r } = await call<{ report: ReportDetail }>('POST', `/${encodeURIComponent(id)}/${command}`);
    console.log(`${STATUS[r.status]} (${r.handledAt ? at(r.handledAt) : '-'})`);
  } else {
    console.error(`쓰는 법: npm run ai:reports -- ${USAGE}`);
    process.exit(1);
  }
}

await main();
