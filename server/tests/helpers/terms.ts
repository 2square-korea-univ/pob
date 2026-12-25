import { NEW_TERMS_DAY } from '../../../packages/shared/src/newTerms.js';

/** 바뀐 약관이 시행되는 순간 (한국 시각 0시, ms) */
export const TERMS_START = Date.parse(`${NEW_TERMS_DAY}T00:00:00+09:00`);

/** 시행 뒤의 서버 시계 — createApp({ clock }). 나이 구간·카카오 알림은 시행 뒤에만 켜진다 */
export const afterTerms = () => TERMS_START;
