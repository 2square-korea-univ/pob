import { createDb } from '../../src/db/index.js';
import { backfillNicknames } from '../../src/social/nicknames.js';

/**
 * nicknameMigration.test.ts가 다른 프로세스로 띄운다 — `node --import tsx backfillNicknames.ts <DB 파일> <비밀값> <시각 ms>`.
 * DB를 열고 "ready"를 쓴 뒤 stdin에 한 줄이 오면 옮기고 결과를 JSON 한 줄로 쓴다 (둘을 띄워 놓고 같은 때 출발시키려고).
 */
const [file, secret, now] = process.argv.slice(2);
const { db, sqlite } = createDb(`file:${file}`);

process.stdin.once('data', () => {
  const result = backfillNicknames(db, secret, Number(now));
  sqlite.close();
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.stdin.destroy();
});
process.stdout.write('ready\n');
