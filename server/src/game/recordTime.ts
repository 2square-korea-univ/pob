/**
 * 기록 시각 — 앱이 이 기기에서 쓴 때(writtenAt)를 보내면 그 시각을 기록 시각으로 쓴다(오프라인에서 쓴 기록을 나중에 보낼 때,
 * 일지의 시각이 보낸 때가 되지 않게). 기기 시계를 그대로 믿지는 않는다 — 지난 7일 안이고 미래가 아닐 때만 받고,
 * 아니면 서버가 받은 때. 날짜(date)는 원래처럼 앱이 정한 날이다.
 */

/** 이보다 오래전에 썼다는 시각은 받지 않는다 (대기열이 이만큼 묵는 일은 드물고, 시계가 틀린 기기일 수 있다) */
export const WRITTEN_AT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function recordTimeOf(writtenAt: string | undefined, now: Date = new Date()): string {
  const received = now.toISOString();
  if (!writtenAt) return received;
  const at = Date.parse(writtenAt);
  if (!Number.isFinite(at) || at > now.getTime() || now.getTime() - at > WRITTEN_AT_MAX_AGE_MS) return received;
  return new Date(at).toISOString();
}
