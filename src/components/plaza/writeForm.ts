/**
 * 광장 글쓰기 칸 → 서버에 보낼 글(PlazaPostDraft). 화면은 칸만 고치고, 보낼 수 있는지·무엇이 빠졌는지는 여기서 정한다.
 * 서버가 같은 규칙으로 다시 막는다(server/src/plaza/routes.ts) — 여기는 미리 알려 주는 자리다.
 */
import {
  type HobbyId,
  PLAZA_LIMITS,
  type PlazaDetail,
  type PlazaKind,
  type PlazaPost,
  type PlazaPostDraft,
  type PlazaProblem,
  type PrivacyWarning,
  type RegionKey,
  plazaPrivacyWarnings,
  plazaProblems,
} from '../../../packages/shared/src';

export interface WriteForm {
  kind: PlazaKind;
  hobbyId: HobbyId | null;
  region: RegionKey | null;
  title: string;
  body: string;
  contact: string;
  /** 모임·대회 yyyy-mm-dd */
  date: string | null;
  /** 모임·대회 hh:mm */
  time: string | null;
  /** 모임·대회·과외 */
  online: boolean;
  /** 중고 가격·과외 수업료 (숫자만, 빈칸이면 과외는 "연락해서") */
  price: string;
  /** 중고 나눔 */
  free: boolean;
  subject: string;
  adult: boolean;
}

export function emptyForm(kind: PlazaKind, region: RegionKey | null): WriteForm {
  return {
    kind,
    hobbyId: null,
    region,
    title: '',
    body: '',
    contact: '',
    date: null,
    time: null,
    online: false,
    price: '',
    free: false,
    subject: '',
    adult: false,
  };
}

/** 고치기: 올린 글을 칸으로 */
export function formOf(post: PlazaPost): WriteForm {
  const d = post.detail;
  const startsAt = d.kind === 'meetup' || d.kind === 'race' ? d.startsAt : null;
  return {
    kind: post.kind,
    hobbyId: post.hobbyId,
    region: post.region,
    title: post.title,
    body: post.body,
    contact: '',
    date: startsAt ? startsAt.slice(0, 10) : null,
    time: startsAt ? startsAt.slice(11, 16) : null,
    online: d.kind === 'used' ? false : d.online,
    price: d.kind === 'used' ? String(d.price) : d.kind === 'lesson' && d.price !== null ? String(d.price) : '',
    free: d.kind === 'used' && d.price === 0,
    subject: d.kind === 'lesson' ? d.subject : '',
    adult: d.kind === 'lesson',
  };
}

function parsePrice(text: string): number | null {
  const digits = text.replace(/[^\d]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return n <= PLAZA_LIMITS.price ? n : null;
}

function detailOf(form: WriteForm): PlazaDetail | string {
  switch (form.kind) {
    case 'meetup':
    case 'race':
      if (!form.date || !form.time) return '날짜와 시각을 골라 주세요';
      return { kind: form.kind, startsAt: `${form.date}T${form.time}`, online: form.online };
    case 'used': {
      if (form.free) return { kind: 'used', price: 0 };
      const price = parsePrice(form.price);
      return price === null ? '가격을 적어 주세요 (나눔이면 나눔을 골라요)' : { kind: 'used', price };
    }
    case 'lesson': {
      if (!form.subject.trim()) return '어떤 과목인지 적어 주세요';
      const price = form.price.trim() ? parsePrice(form.price) : null;
      if (form.price.trim() && price === null) return '수업료를 숫자로 적어 주세요';
      return { kind: 'lesson', subject: form.subject.trim(), online: form.online, price };
    }
  }
}

export interface FormCheck {
  /** 보낼 수 있으면 사진 id만 붙이면 되는 글 */
  draft: Omit<PlazaPostDraft, 'photoIds'> | null;
  /** 보낼 수 없는 첫 까닭 (빈칸) */
  missing: string | null;
  /** 서버도 막는 것 — 고쳐야 올라간다 */
  problems: PlazaProblem[];
  /** 막지 않는 안내 (주소·회사·이름·건강) */
  warnings: PrivacyWarning[];
}

/** 고치기에서는 연락 방법을 쓴 사람 본인이 연락하기 API로 받아 칸에 채운다 */
export function checkForm(form: WriteForm): FormCheck {
  const texts = [form.title, form.body, form.kind === 'lesson' ? form.subject : ''];
  const problems = plazaProblems(form.kind, texts, form.contact);
  const warnings = plazaPrivacyWarnings([form.title, form.body]);
  const detail = detailOf(form);
  // 화면 차례(취미 → 제목 → 날짜·가격·과목 → 동네 → 본문 → 연락 → 성인 확인)대로 첫 빈칸을 알려 준다
  const missing = !form.hobbyId
    ? '취미를 골라 주세요'
    : form.title.trim().length < 2
      ? '제목을 두 글자 이상 적어 주세요'
      : typeof detail === 'string'
        ? detail
        : !form.region && !(form.kind !== 'used' && form.online)
          ? '동네를 골라 주세요 (온라인이면 없어도 돼요)'
          : !form.body.trim()
            ? '본문을 한 줄 적어 주세요'
            : form.contact.trim().length < 2
              ? '연락 방법을 적어 주세요'
              : form.kind === 'lesson' && !form.adult
                ? '성인 확인에 체크해 주세요'
                : null;
  if (missing || typeof detail === 'string' || !form.hobbyId) return { draft: null, missing, problems, warnings };
  return {
    draft: {
      hobbyId: form.hobbyId,
      region: form.region,
      title: form.title.trim(),
      body: form.body.trim(),
      contact: form.contact.trim(),
      detail,
      adultConfirmed: form.kind === 'lesson' && form.adult,
    },
    missing: null,
    problems,
    warnings,
  };
}
