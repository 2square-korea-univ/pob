import { parsePendingRecordJobs, pendingRecordJobsFor, RECORD_QUEUE_KEY, type RecordJob, withoutRecordJob } from './recordQueue';
import type { KeyValueStore } from './unsavedResults';

/** 앱(AppState)이 내려가 있을 때 이 기기의 못 보낸 기록을 읽고 지운다 — 멈춤 화면과 계정 지우기 확인 */

const read = (store: KeyValueStore) => store.getItem(RECORD_QUEUE_KEY).then(parsePendingRecordJobs, () => []);

export async function loadUnsentRecords(store: KeyValueStore, account: string | null): Promise<RecordJob[]> {
  return pendingRecordJobsFor(await read(store), account)
    .map(({ job }) => job)
    .reverse();
}

export async function withoutUnsentRecord(store: KeyValueStore, entryId: string): Promise<void> {
  await store.setItem(RECORD_QUEUE_KEY, JSON.stringify(withoutRecordJob(await read(store), entryId)));
}
