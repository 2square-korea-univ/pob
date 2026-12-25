import { sql } from 'drizzle-orm';

import type { DB } from './index.js';

/**
 * 지운 것의 표식 (표 gone_marks, schema.ts). 옛 백업을 복원할 때 그 뒤에 지운 것이 되살아나지 않게 하고, 그 근거가 모자라면
 * 멈추게 한다 (scripts/deploy/restore.sh carry_decisions, 규칙은 docs/OPERATIONS.md "백업과 복원").
 *
 * - 줄이 빠질 때마다 DB가 다음 순번으로 적는다(트리거). 코드가 적지 않는 까닭: 지우는 자리가 여럿이고, 앞 버전으로 되돌린 동안
 *   지운 것도 남아야 한다. 마이그레이션 파일에 두지 않는 까닭: 표를 다시 만드는 마이그레이션은 트리거를 말없이 지운다.
 * - KEEP_HOURS가 지나면 치운다. 순번은 다시 쓰지 않으므로(AUTOINCREMENT) 치운 것도 빈 순번으로 드러난다. 복원은 날짜를 보지 않고,
 *   백업이 뜬 뒤의 순번이 하나도 비지 않을 때만 표식을 믿는다. 백업이 기간보다 오래 남아도, 늦게 치워도, 시계가 틀려도 같다.
 * - 백업 파일에는 싣지 않는다 (scripts/deploy/lib.sh snapshot_db). 실으면 그 백업이 사는 만큼 더 남는다.
 */

/** 표식을 두는 시간 — 백업(lib.sh drop_old_backups)과 같은 13일 23시간. 한 시간마다 치우므로 14일을 넘기지 않는다 */
export const KEEP_HOURS = 14 * 24 - 1;

const HOUR = '%Y-%m-%dT%H:00:00Z';
/** 치울 줄. now는 SQLite의 때. 앞날로 적힌 것(시계가 앞서 있던 동안)도 치운다 — 두면 시계가 돌아온 뒤 그만큼 더 남는다 */
const expired = (now: string) =>
  `gone_at <= strftime('${HOUR}', ${now}, '-${KEEP_HOURS} hours') OR gone_at > strftime('${HOUR}', ${now}, '+1 hour')`;

/** 기록과 공유 카드는 번호를 적지 않는다 — 그런 일이 있었다는 것만으로 복원이 멈춘다 */
const TRIGGERS = [
  { name: 'users_gone', table: 'users', mark: 'substr(OLD.id, 1, 18)', kind: "'account'" },
  { name: 'plaza_photos_gone', table: 'plaza_photos', mark: 'substr(OLD.id, 1, 18)', kind: "iif(OLD.post_id IS NULL, 'draft', 'photo')" },
  { name: 'entries_gone', table: 'entries', mark: 'NULL', kind: "'record'" },
  { name: 'feed_posts_gone', table: 'feed_posts', mark: 'NULL', kind: "'card'" },
].map(({ name, table, mark, kind }) =>
  sql.raw(`
  CREATE TRIGGER IF NOT EXISTS ${name} AFTER DELETE ON ${table}
  BEGIN
    INSERT INTO gone_marks (mark, kind, gone_at) VALUES (${mark}, ${kind}, strftime('${HOUR}', 'now'));${
      // 치울 줄을 모르는 앞 버전 서버가 도는 동안에도 치워지게. 기록은 한 번에 수천 줄이 빠질 수 있어 뺐다
      mark === 'NULL' ? '' : `
    DELETE FROM gone_marks WHERE ${expired("'now'")};`
    }
  END`),
);

/** 켤 때마다 부른다 */
export function watchGone(db: DB) {
  for (const trigger of TRIGGERS) db.run(trigger);
  settleOrigin(db);
}

/**
 * 이 DB의 계보를 정한다. 있으면 그대로 둔다. 지운 것을 옮기지 않고 놓인 DB는 그동안 지운 것을 모르므로 새 계보로 바꾼다(renew) —
 * 그 앞의 백업을 다시 복원할 때 표식이 빠짐없다고 믿지 않게.
 */
export function settleOrigin(db: DB, { renew = false } = {}) {
  if (renew) db.run(sql`DELETE FROM gone_marks WHERE kind = 'origin'`);
  db.run(sql`INSERT INTO gone_marks (mark, kind) SELECT lower(hex(randomblob(16))), 'origin'
    WHERE NOT EXISTS (SELECT 1 FROM gone_marks WHERE kind = 'origin')`);
}

/** 기한이 지난 표식을 치운다. 계보(때가 없다)와 지금까지의 순번은 남는다 */
export const dropOldMarks = (db: DB, nowMs: number): number =>
  db.run(sql.raw(`DELETE FROM gone_marks WHERE ${expired(`${Math.floor(nowMs / 1000)}, 'unixepoch'`)}`)).changes;
