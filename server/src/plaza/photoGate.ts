import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import { settleOrigin } from '../db/goneMarks.js';
import type { DB } from '../db/index.js';
import { plazaPhotos } from '../db/schema.js';
import { errorKind } from '../ops/safeLog.js';

/**
 * 광장 사진 폴더의 문 (2026-12-25). 확인하지 않은 사진과 내린 사진이 되돌리기나 DB 복원으로 열리지 않게 한다.
 * DB에 적은 것만으로는 막지 못한다 — DB도 함께 되돌아가고, 앞 버전의 코드와 스크립트는 바꿀 수 없다.
 *
 * 1. 사진 확인을 모르는 앞 버전은 사진 파일에 닿지 못한다. 그 버전은 PLAZA_PHOTO_DIR에서 사진을 찾아 누구에게나 주므로, 파일은
 *    `<PLAZA_PHOTO_DIR>-gated`에 두고 원래 자리는 아무 데도 가리키지 않는 링크로 막는다. 앞 버전에서는 사진 보기가 모두 404,
 *    올리기는 실패하고 글과 계정 지우기는 그대로 된다. 보통 파일로 막으면 앞 버전의 계정 지우기가 ENOTDIR로 깨진다.
 *    배포의 마이그레이션 단계(db/migrate.ts)가 컨테이너를 바꾸기 전에 막으므로 새 버전이 한 번도 뜨지 못해도 막혀 있다.
 * 2. DB 파일이 바뀌었으면 거기 적힌 "확인함"을 믿지 않는다. 믿는 DB 파일을 폴더 옆에 적어 두고, 켤 때 다르면 확인한 사진을
 *    모두 확인 전으로 돌리고 새 계보로 바꾼다(db/goneMarks.ts settleOrigin). restore.sh는 복원 직전의 광장 상태를 옮긴 DB만 믿는 것으로 적는다.
 */

/** 막은 자리의 링크가 가리키는 이름 — 이 이름으로는 아무것도 만들지 않는다 */
const CLOSED = 'closed-by-photo-review';

/** 사진 파일이 있는 폴더. scripts/deploy/lib.sh의 PHOTO_DIR과 같아야 한다 */
export const gatedPhotoDir = (configured: string) => `${path.resolve(configured)}-gated`;

const isClosed = (dir: string) => {
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  return !!stat?.isSymbolicLink() && fs.readlinkSync(dir) === CLOSED;
};

/** 원래 폴더의 사진을 옮기고 그 자리를 막는다. 막힌 뒤에 다시 불러도 같다. 막지 못하면 던진다 */
export function closeOldPhotoDir(configured: string): string {
  const old = path.resolve(configured);
  const dir = gatedPhotoDir(configured);
  // 옮기는 사이 도는 앞 버전이 사진을 받아 폴더를 다시 만들 수 있다 — 그 사진까지 옮긴다
  for (let left = 5; !isClosed(old); left -= 1) {
    try {
      if (!fs.lstatSync(old, { throwIfNoEntry: false })) {
        fs.mkdirSync(path.dirname(old), { recursive: true });
      } else if (!fs.existsSync(dir)) {
        fs.renameSync(old, dir);
      } else {
        for (const name of fs.readdirSync(old)) fs.renameSync(path.join(old, name), path.join(dir, name));
        fs.rmdirSync(old);
      }
      fs.symlinkSync(CLOSED, old);
    } catch (error) {
      const again = ['EEXIST', 'ENOTEMPTY', 'ENOENT'].includes((error as NodeJS.ErrnoException).code ?? '');
      if (!again || left === 0) throw error;
    }
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * DB 파일의 번호와 만든 때(초) — restore.sh가 `stat -c '%i-%W'`로 적는 것과 같다. 만든 때를 모르는 파일 시스템이면 0.
 * 만든 때를 모르면 Node는 바꾼 때(ctime)를 대신 준다. 그런데 방금 만든 DB도 리눅스의 시계 눈금(4ms) 안에 다 쓰면 둘이 같다. 모르는 것으로
 * 잘못 적으면 다음에 켤 때 다른 DB로 보여 확인한 사진이 모두 확인 전으로 돌아간다 — 그래서 같을 때는 바꾼 때만 옮겨 보고 가린다.
 */
function markOf(dbPath: string): string {
  const look = () => fs.statSync(dbPath, { bigint: true });
  const first = look();
  let now = first;
  const same = () => now.birthtimeNs === now.ctimeNs;
  for (let left = 20; left > 0 && same() && now.ctimeNs === first.ctimeNs; left -= 1) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    fs.chmodSync(dbPath, Number(first.mode) & 0o777); // 권한은 그대로, 바꾼 때만 지금으로
    now = look();
  }
  return `${now.ino}-${same() ? 0 : now.birthtimeNs / 1_000_000_000n}`;
}

function readOrNull(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** 믿는 DB 파일이 아니면 확인한 사진을 모두 확인 전으로 돌리고 그 수를 돌려준다. 요청을 받기 전에 부른다 */
export function holdPhotosOfReplacedDb(db: DB, dbPath: string, photoDir: string): number {
  if (dbPath === ':memory:') return 0;
  const trusted = `${photoDir}.trusted-db`;
  const mark = markOf(dbPath);
  // 두 줄일 때가 있다: restore.sh가 파일을 바꾸기 직전에 지금 것과 새것을 함께 적는다 — 그 사이 끊겨도 어느 쪽이든 믿는다
  if (readOrNull(trusted)?.split('\n').includes(mark)) return 0;
  const held = db.update(plazaPhotos).set({ review: 'pending', reviewedAt: null }).where(eq(plazaPhotos.review, 'approved')).run().changes;
  settleOrigin(db, { renew: true });
  try {
    fs.writeFileSync(trusted, `${mark}\n`);
  } catch (error) {
    // 적지 못하면 다음에 켤 때 다시 확인 전이 될 뿐이다 — 이것 때문에 앱을 세우지 않는다
    console.error(`[plaza] 믿는 DB를 적지 못함: ${errorKind(error)}`);
  }
  return held;
}
