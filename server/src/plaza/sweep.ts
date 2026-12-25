import { and, inArray, isNull, lt } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import type { DB } from '../db/index.js';
import { plazaPhotos } from '../db/schema.js';
import { errorKind } from '../ops/safeLog.js';
import { dropExpiredHolds } from '../social/nicknames.js';
import { kstDay, pruneUsage } from '../usage.js';
import { photoExtension } from './photos.js';

/**
 * 광장 사진 청소 (2026-12-10). 서버가 켜질 때 한 번, 그 뒤 SWEEP_INTERVAL_MS마다 돈다.
 *
 * - 글에 붙지 않은 사진: 글을 쓰다 그만두면 올린 사진이 남는다. 올린 지 ORPHAN_PHOTO_MS가 지나면 줄과 파일을 지운다.
 *   글쓰기 화면을 하루 넘게 열어 두는 일은 드물고, 그래도 지워졌으면 글을 올릴 때 사진을 다시 고르면 된다.
 * - 줄이 없는 파일: 줄을 지운 뒤 파일 지우기가 실패했거나 손으로 옮긴 파일. STRAY_FILE_MS보다 오래된 것만 지운다
 *   (올리기는 파일을 쓰고 바로 줄을 넣으므로 그 사이에 걸리지 않게).
 * - 닉네임 묶음(nickname_holds): 기한이 지난 줄은 지운다 — 지운 계정의 비교값도 30일을 넘겨 두지 않는다.
 * - 하루 사용량(daily_usage): 상한은 오늘만 보므로 USAGE_KEEP_DAYS보다 오래된 날은 지운다.
 */

/** 청소 주기 — 한 시간 */
export const SWEEP_INTERVAL_MS = 60 * 60 * 1000;
/** 글에 붙지 않은 사진은 올린 지 하루 뒤 지운다 */
export const ORPHAN_PHOTO_MS = 24 * 60 * 60 * 1000;
/** 줄이 없는 파일은 한 시간 넘은 것만 지운다 */
export const STRAY_FILE_MS = 60 * 60 * 1000;
/** 하루 사용량 줄은 30일 남긴다 (운영자가 지난 비용을 볼 수 있게) */
export const USAGE_KEEP_DAYS = 30;

type PhotoRow = Pick<typeof plazaPhotos.$inferSelect, 'id' | 'mime'>;

export function photoFilePath(photoDir: string, row: PhotoRow): string {
  return path.join(photoDir, `${row.id}.${photoExtension(row.mime as 'image/jpeg' | 'image/png')}`);
}

export function removePhotoFiles(photoDir: string, rows: PhotoRow[]): void {
  for (const r of rows) fs.rmSync(photoFilePath(photoDir, r), { force: true });
}

export interface SweepResult {
  orphans: number;
  strays: number;
  usageRows: number;
  nicknameHolds: number;
}

export function sweepPlaza(db: DB, photoDir: string, nowMs: number = Date.now()): SweepResult {
  const orphanRows = db
    .select({ id: plazaPhotos.id, mime: plazaPhotos.mime })
    .from(plazaPhotos)
    .where(and(isNull(plazaPhotos.postId), lt(plazaPhotos.createdAt, new Date(nowMs - ORPHAN_PHOTO_MS).toISOString())))
    .all();
  for (let i = 0; i < orphanRows.length; i += 500) {
    const ids = orphanRows.slice(i, i + 500).map((r) => r.id);
    db.delete(plazaPhotos).where(and(isNull(plazaPhotos.postId), inArray(plazaPhotos.id, ids))).run();
  }
  removePhotoFiles(photoDir, orphanRows);

  let strays = 0;
  if (fs.existsSync(photoDir)) {
    const known = new Set(
      db
        .select({ id: plazaPhotos.id, mime: plazaPhotos.mime })
        .from(plazaPhotos)
        .all()
        .map((r) => path.basename(photoFilePath(photoDir, r))),
    );
    for (const name of fs.readdirSync(photoDir)) {
      if (known.has(name) || !/^[0-9a-f-]{36}\.(jpg|png)$/.test(name)) continue;
      const file = path.join(photoDir, name);
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      if (!stat?.isFile() || nowMs - stat.mtimeMs < STRAY_FILE_MS) continue;
      fs.rmSync(file, { force: true });
      strays += 1;
    }
  }

  const usageRows = pruneUsage(db, kstDay(nowMs - USAGE_KEEP_DAYS * 24 * 60 * 60 * 1000));
  const nicknameHolds = dropExpiredHolds(db, nowMs);
  return { orphans: orphanRows.length, strays, usageRows, nicknameHolds };
}

/** 서버가 켜질 때 한 번 돌리고 한 시간마다 다시 돈다. 타이머는 프로세스를 붙잡지 않는다 */
export function startPlazaSweep(db: DB, photoDir: string, log: (message: string) => void = console.log): void {
  const run = () => {
    try {
      const r = sweepPlaza(db, photoDir);
      if (r.orphans + r.strays + r.usageRows + r.nicknameHolds > 0) {
        log(
          `[sweep] 글에 붙지 않은 사진 ${r.orphans}, 줄 없는 파일 ${r.strays}, 지난 사용량 ${r.usageRows}줄, 닉네임 묶음 ${r.nicknameHolds}줄 지움`,
        );
      }
    } catch (error) {
      log(`[sweep] 청소 실패: ${errorKind(error)}`);
    }
  };
  run();
  setInterval(run, SWEEP_INTERVAL_MS).unref();
}
