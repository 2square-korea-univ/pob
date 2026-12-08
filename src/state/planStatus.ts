/**
 * 계획 탭에 보일 상태. 처음 불러올 때 오프라인이면 'offline'이지만, 불러온 뒤 연결이 끊기면 받은 목록은
 * 'ready' 그대로라 바꾼 계획이 대기열에서 기다리는데도 오프라인 안내가 뜨지 않았다.
 * 보내려다 서버에 닿지 못했고(unreached) 아직 못 보낸 것이 있으면 'offline'으로 보인다.
 * RN에 기대지 않는 순수 모듈이라 서버 테스트(server/tests/planStatus.test.ts)가 본다.
 */
export type PlansStatus = 'loading' | 'ready' | 'error' | 'offline';

export function shownPlansStatus(loaded: PlansStatus, unreached: boolean, pending: number): PlansStatus {
  return loaded === 'ready' && unreached && pending > 0 ? 'offline' : loaded;
}
