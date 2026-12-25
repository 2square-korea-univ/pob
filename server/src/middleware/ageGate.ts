import {
  type AgeBand,
  canJoinSocial,
  canReadPlaza,
  canWritePlaza,
  needsGuardianConsent,
} from '../../../packages/shared/src/age.js';

/**
 * 나이 구간으로 막는 길 한곳 — 인증 미들웨어(auth.ts requireUser)가 요청마다 묻는다.
 * 규칙은 packages/shared/src/age.ts, 여기는 그 규칙을 주소에 잇는다. 새 친구·파티 길은 SOCIAL에, 광장 길은 PLAZA에 걸린다.
 */

export type AgeDenial = 'age_required' | 'guardian_required' | 'plaza_closed';

export const AGE_DENIAL_MESSAGE: Readonly<Record<AgeDenial, string>> = {
  age_required: '나이 구간을 먼저 골라 주세요.',
  guardian_required: '보호자 동의 준비 중이에요.',
  plaza_closed: '광장은 만 14세부터 열려요.',
};

const SOCIAL = /^\/(friends|invites|parties|party|guilds|social)(\/|$)/;
const PLAZA = /^\/(plaza|feed)(\/|$)/;
const SHARE = /^\/adventures\/[^/]+\/share$/;
/** 나이를 고르고, 계정을 지키고, 보호자 동의를 받는 길 — 막으면 풀 길이 없다 */
const ALWAYS = /^\/(me\/age|auth\/link|guardian(\/.*)?)$/;
/** 고르기 전의 공유(SHARE)는 라우트가 막는다 — 그 기록을 나만 보기로 저장하고 거절한다 (app.ts) */
/** 고르기 전에도 되는 광장 쓰기 — 보는 데 필요하거나 스스로 지키는 것. 여기 없는 광장 쓰기는 막는다 */
const PLAZA_WITHOUT_AGE = [
  /^PUT \/plaza\/me$/,
  /^POST \/plaza\/posts\/[^/]+\/(close|report|report-author|block)$/,
  /^POST \/plaza\/ads\/[^/]+\/report$/,
  /^POST \/feed\/[^/]+\/reactions$/,
];

/** 친구·파티를 쓸 수 있는 사람인지 — 초대한 쪽처럼 요청을 보내지 않은 사람을 볼 때 */
export function canBeJoined(band: AgeBand | null, consented: boolean): boolean {
  return canJoinSocial(band) && (consented || !needsGuardianConsent(band));
}

/**
 * 바뀐 약관이 시행되기 전에는 나이 구간을 묻지 않는다 — 고르지 않은 계정을 막지도 않는다.
 * 이미 고른 계정(시행일을 뒤늦게 미뤘을 때)은 고른 구간대로 지킨다
 */
export function ageUnasked(band: AgeBand | null, asking: boolean): boolean {
  return band === null && !asking;
}

export function ageDenial({
  method,
  path,
  band,
  asking,
  consented,
}: {
  method: string;
  path: string;
  band: AgeBand | null;
  /** 나이 구간을 묻는 때인지 (바뀐 약관이 시행됐는지) */
  asking: boolean;
  /** 만 14세 미만의 보호자가 동의했다 */
  consented: boolean;
}): AgeDenial | null {
  // 지우기·끊기·내리기는 언제나 된다
  if (method === 'DELETE' || ALWAYS.test(path) || ageUnasked(band, asking)) return null;
  const reading = method === 'GET' || method === 'HEAD';
  const social = SOCIAL.test(path);
  if (needsGuardianConsent(band) && !consented && (social || !reading)) return 'guardian_required';
  const plaza = PLAZA.test(path);
  const share = !reading && SHARE.test(path);
  if ((plaza || share) && !canReadPlaza(band)) return 'plaza_closed';
  if (social && !canJoinSocial(band)) return 'age_required';
  const plazaWrite = plaza && !reading && !PLAZA_WITHOUT_AGE.some((p) => p.test(`${method} ${path}`));
  return plazaWrite && !canWritePlaza(band) ? 'age_required' : null;
}
