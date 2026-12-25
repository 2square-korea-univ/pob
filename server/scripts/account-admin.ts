import 'dotenv/config';

import { deleteAccountById, findAccounts, MIN_WORDS } from '../src/accounts/deleteRequest.js';
import { createDb } from '../src/db/index.js';
import { cleanResidue } from '../src/db/residue.js';
import { env } from '../src/env.js';
import { gatedPhotoDir } from '../src/plaza/photoGate.js';
import { newTermsAt } from '../../packages/shared/src/newTerms.js';

/**
 * 메일로 온 계정 삭제 요청 처리. 컨테이너 안에서 DB를 바로 연다(바깥에서 부를 수 있는 API는 두지 않는다).
 *
 *   npm run account:admin -- find <처음 쓴 날 YYYY-MM-DD> <마지막으로 쓴 날> <낱말> <낱말> [낱말…]
 *   npm run account:admin -- delete <계정 번호> --yes          되돌릴 수 없다
 */

const USAGE = 'find <처음 쓴 날> <마지막으로 쓴 날> <낱말> <낱말> [낱말…] (날짜는 YYYY-MM-DD, 낱말은 두 글자 이상) | delete <계정 번호> --yes';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const [command, ...args] = process.argv.slice(2);
const { db, sqlite } = createDb(env.DATABASE_URL);

if (command === 'find' && DAY.test(args[0] ?? '') && DAY.test(args[1] ?? '') && args.length >= 2 + MIN_WORDS) {
  const found = findAccounts(db, args[0]!, args[1]!, args.slice(2));
  if (found.length === 0) console.log('맞는 계정이 없어요.');
  for (const a of found) {
    console.log(`${a.id}  처음 ${a.firstDay}  마지막 ${a.lastDay}  기록 ${a.records}  광장 글 ${a.plazaPosts}  로그인 ${a.logins.join(',') || '-'}`);
  }
  if (found.length > 1) console.log('둘 이상이면 지우지 말고, 메일로 낱말을 더 받아 하나로 좁히세요.');
  if (found.length === 1) console.log('아직 지우지 마세요. 기록을 몇 개쯤 남겼는지 메일로 묻고, 위의 수와 비슷할 때만 지우세요. 남의 계정일 수 있어요.');
  if (found.some((a) => a.logins.length > 0)) console.log('로그인을 이은 계정이에요. 메일로 지우지 말고, 웹에서 로그인해 직접 지우도록 안내하세요.');
} else if (command === 'delete' && args[0] && args[1] === '--yes') {
  const now = Date.now();
  const hold = newTermsAt(now, env.NEW_TERMS_POSTPONED_TO).inForce ? { now, secret: env.JWT_SECRET } : null;
  const done = deleteAccountById(db, args[0], { photos: gatedPhotoDir(env.PLAZA_PHOTO_DIR), avatars: env.AVATAR_DIR }, hold);
  console.log(done ? '지웠어요.' : '그런 계정이 없어요.');
  if (!done) process.exitCode = 1;
  else if (!cleanResidue(sqlite)) console.log('DB를 다른 곳에서 쓰는 중이라 파일에 남은 글자는 새벽에 서버가 비워요.');
} else {
  console.error(`쓰는 법: npm run account:admin -- ${USAGE}`);
  process.exitCode = 1;
}
sqlite.close();
