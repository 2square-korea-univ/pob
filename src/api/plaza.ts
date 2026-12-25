/**
 * 광장 사용자 글 API (서버 /plaza/*, docs/API_SPEC.md "광장").
 * 연락 방법은 contact()로만 받는다 — 목록·상세에는 없다.
 */
import { isWebLink } from '../../packages/shared/src';
import type {
  PlazaAd,
  PlazaMe,
  PlazaPhoto,
  PlazaPost,
  PlazaPostDraft,
  PlazaReportReason,
  PlazaReportTarget,
  PrivacyWarning,
  HobbyId,
  RegionKey,
} from '../../packages/shared/src';
import { request } from './client';

export interface PlazaFeedResponse {
  me: PlazaMe;
  posts: PlazaPost[];
  ad: PlazaAd | null;
}

/** 사진 한 장(base64) 올리기는 일반 요청보다 오래 걸릴 수 있다 */
const PHOTO_TIMEOUT_MS = 30_000;

/** 사람 신고도 글 id로 보낸다 — 앱은 쓴 사람의 계정 id를 모른다 */
const REPORT_PATH: Record<PlazaReportTarget, (id: string) => string> = {
  post: (id) => `/plaza/posts/${id}/report`,
  person: (id) => `/plaza/posts/${id}/report-author`,
  ad: (id) => `/plaza/ads/${id}/report`,
};

export const plazaApi = {
  me() {
    return request<{ me: PlazaMe }>('/plaza/me');
  },
  setMe(body: { region?: RegionKey; hobbies?: HobbyId[] }) {
    return request<{ me: PlazaMe }>('/plaza/me', { method: 'PUT', body });
  },
  /** 앞 버전 서버(되돌렸을 때)는 연결할 주소가 없는 광고도 내려 준다 — 눌러도 갈 곳이 없으니 버린다 */
  async feed(): Promise<PlazaFeedResponse> {
    const feed = await request<PlazaFeedResponse>('/plaza/feed');
    return isWebLink(feed.ad?.url) ? feed : { ...feed, ad: null };
  },
  mine() {
    return request<{ posts: PlazaPost[] }>('/plaza/posts/mine');
  },
  post(id: string) {
    return request<{ post: PlazaPost }>(`/plaza/posts/${id}`);
  },
  create(draft: PlazaPostDraft) {
    return request<{ post: PlazaPost; privacyWarnings: PrivacyWarning[] }>('/plaza/posts', { method: 'POST', body: draft });
  },
  update(id: string, draft: PlazaPostDraft) {
    return request<{ post: PlazaPost; privacyWarnings: PrivacyWarning[] }>(`/plaza/posts/${id}`, { method: 'PUT', body: draft });
  },
  close(id: string) {
    return request<{ post: PlazaPost }>(`/plaza/posts/${id}/close`, { method: 'POST' });
  },
  contact(id: string) {
    return request<{ contact: string }>(`/plaza/posts/${id}/contact`, { method: 'POST' });
  },
  report(target: PlazaReportTarget, id: string, reason: PlazaReportReason) {
    return request<{ ok: true }>(REPORT_PATH[target](id), { method: 'POST', body: { reason } });
  },
  block(id: string) {
    return request<{ ok: true }>(`/plaza/posts/${id}/block`, { method: 'POST' });
  },
  blocks() {
    return request<{ blocks: { id: string; createdAt: string }[] }>('/plaza/blocks');
  },
  unblock(blockId: string) {
    return request<{ ok: true }>(`/plaza/blocks/${blockId}`, { method: 'DELETE' });
  },
  /** 기기에서 줄여 다시 저장한 JPEG(base64). 서버가 메타데이터를 한 번 더 지운다 */
  uploadPhoto(base64: string) {
    return request<{ photo: PlazaPhoto }>('/plaza/photos', { method: 'POST', body: { data: base64 }, timeoutMs: PHOTO_TIMEOUT_MS });
  },
};
