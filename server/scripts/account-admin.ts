import 'dotenv/config';

import { deleteAccountById, findAccounts } from '../src/accounts/deleteRequest.js';
import { createDb } from '../src/db/index.js';
import { env } from '../src/env.js';

/**
 * 메일로 온 계정 삭제 요청 처리. 컨테이너 안에서 DB를 바로 연다(바깥에서 부를 수 있는 API는 두지 않는다).
 *
 *   npm run account:admin -- find <처음 쓴 날 YYYY-MM-DD> <기록 속 낱말> [낱말…]
 *   npm run account:admin -- delete <계정 번호> --yes          되돌릴 수 없다
 */

const USAGE = 'find <YYYY-MM-DD> <낱말> [낱말…] | delete <계정 번호> --yes';

const [command, ...args] = process.argv.slice(2);
const { db, sqlite } = createDb(env.DATABASE_URL);

if (command === 'find' && /^\d{4}-\d{2}-\d{2}$/.test(args[0] ?? '') && args.length > 1) {
  const found = findAccounts(db, args[0]!, args.slice(1));
  if (found.length === 0) console.log('맞는 계정이 없어요.');
  for (const a of found) {
    console.log(
      `${a.id}  처음 ${a.firstDay}  마지막 기록 ${a.lastRecordDay ?? '-'}  기록 ${a.records}  광장 글 ${a.plazaPosts}  로그인 ${a.logins.join(',') || '-'}`,
    );
  }
  if (found.length > 1) console.log('둘 이상이면 지우지 말고, 메일로 낱말을 더 받아 하나로 좁히세요.');
} else if (command === 'delete' && args[0] && args[1] === '--yes') {
  const done = deleteAccountById(db, args[0], { photos: env.PLAZA_PHOTO_DIR, avatars: env.AVATAR_DIR });
  console.log(done ? '지웠어요.' : '그런 계정이 없어요.');
  if (!done) process.exitCode = 1;
} else {
  console.error(`쓰는 법: npm run account:admin -- ${USAGE}`);
  process.exitCode = 1;
}
sqlite.close();
