import { and, eq, inArray, isNull, lt } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import type { DB } from '../db/index.js';
import { plazaPhotos, plazaPosts, plazaRejectedPhotos } from '../db/schema.js';
import { errorKind } from '../ops/safeLog.js';
import { dropExpiredHolds } from '../social/nicknames.js';
import { kstDay, pruneUsage } from '../usage.js';
import { photoExtension } from './photos.js';

/**
 * 광장 사진 파일과 그 청소 (2026-12-10). 청소는 서버가 켜질 때 한 번, 그 뒤 SWEEP_INTERVAL_MS마다 돈다.
 *
 * 누가 볼 수 있는지는 plaza_photos.review가 정한다(plaza/routes.ts). 앞 버전으로 되돌리거나 DB를 복원해도 확인하지 않은
 * 사진이 열리지 않게 하는 것은 photoGate.ts다.
 *
 * - 글에 붙지 않은 사진: 글을 쓰다 그만두면 올린 사진이 남는다. 올린 지 ORPHAN_PHOTO_MS가 지나면 줄과 파일을 지운다.
 *   글쓰기 화면을 하루 넘게 열어 두는 일은 드물고, 그래도 지워졌으면 글을 올릴 때 사진을 다시 고르면 된다.
 * - 남은 파일: 내린 사진(plaza_rejected_photos)의 파일이 그때 안 지워졌으면 바로 다시 지운다. 줄이 없는 파일은 STRAY_FILE_MS보다
 *   오래된 것만 지운다(올리기는 파일을 쓰고 바로 줄을 넣으므로 그 사이에 걸리지 않게). 글을 내리거나 사람을 정지한 것은
 *   사진을 내린 것이 아니다 — 그 사진은 줄이 그대로라 지우지 않는다.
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

export function photoPath(photoDir: string, row: PhotoRow): string {
  return path.join(photoDir, `${row.id}.${photoExtension(row.mime as 'image/jpeg' | 'image/png')}`);
}

/** 사진 파일을 지우고 못 지운 사진 수를 돌려준다. 하나가 안 지워져도 나머지는 지운다 */
export function tryRemovePhotoFiles(photoDir: string, rows: PhotoRow[]): { left: number; error?: unknown } {
  const errors: unknown[] = [];
  for (const row of rows) {
    try {
      const file = photoPath(photoDir, row);
      if (fs.statSync(file, { throwIfNoEntry: false })) fs.rmSync(file, { force: true });
    } catch (error) {
      errors.push(error);
    }
  }
  return { left: errors.length, error: errors[0] };
}

/** 사진 파일을 모두 지운다. 못 지운 것이 있으면 나머지를 지운 뒤 던진다 */
export function removePhotoFiles(photoDir: string, rows: PhotoRow[]): void {
  const { left, error } = tryRemovePhotoFiles(photoDir, rows);
  if (left > 0) throw error;
}

/** 지웠어야 하는데 남아 있는 파일의 이름 — 내린 사진은 바로, 줄이 없는 파일은 strayMs가 지난 것만 */
function leftoverFiles(db: DB, photoDir: string, nowMs: number, strayMs: number): string[] {
  const namesIn = (table: typeof plazaPhotos | typeof plazaRejectedPhotos) =>
    new Set(db.select({ id: table.id, mime: table.mime }).from(table).all().map((row) => path.basename(photoPath(photoDir, row))));
  const kept = namesIn(plazaPhotos);
  const rejected = namesIn(plazaRejectedPhotos);
  if (!fs.existsSync(photoDir)) return [];
  return fs.readdirSync(photoDir).filter((name) => {
    if (kept.has(name) || !/^[0-9a-f-]{36}\.(jpg|png)$/.test(name)) return false;
    const stat = fs.statSync(path.join(photoDir, name), { throwIfNoEntry: false });
    return !!stat?.isFile() && (rejected.has(name) || nowMs - stat.mtimeMs >= strayMs);
  });
}

/**
 * 운영자에게 알릴 남은 파일의 이름. 줄 없는 파일은 청소가 두 번 지나도 남은 것만 — 곧 치워질 것으로 알리지 않게.
 * 폴더를 읽지 못해 알 수 없으면 null.
 */
export function stuckPhotoFiles(db: DB, photoDir: string, nowMs: number): string[] | null {
  try {
    return leftoverFiles(db, photoDir, nowMs, STRAY_FILE_MS + 2 * SWEEP_INTERVAL_MS);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).syscall) return null;
    throw error;
  }
}

export interface SweepResult {
  orphans: number;
  /** 지운 남은 파일 */
  strays: number;
  usageRows: number;
  nicknameHolds: number;
  /** 지우지 못한 파일. 다음 청소에서 다시 한다 */
  failed: number;
  error?: unknown;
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
  const orphanFiles = tryRemovePhotoFiles(photoDir, orphanRows);
  const errors: unknown[] = Array<unknown>(orphanFiles.left).fill(orphanFiles.error);

  // 내린 사진을 모르는 앞 버전에서 운영자가 글을 지우면 그 줄이 남는다
  const removed = db.select({ id: plazaPosts.id }).from(plazaPosts).where(eq(plazaPosts.moderation, 'removed'));
  db.delete(plazaRejectedPhotos).where(inArray(plazaRejectedPhotos.postId, removed)).run();

  let strays = 0;
  for (const name of leftoverFiles(db, photoDir, nowMs, STRAY_FILE_MS)) {
    try {
      fs.rmSync(path.join(photoDir, name), { force: true });
      strays += 1;
    } catch (error) {
      errors.push(error);
    }
  }

  const usageRows = pruneUsage(db, kstDay(nowMs - USAGE_KEEP_DAYS * 24 * 60 * 60 * 1000));
  const nicknameHolds = dropExpiredHolds(db, nowMs);
  return { orphans: orphanRows.length, strays, usageRows, nicknameHolds, failed: errors.length, ...(errors.length > 0 ? { error: errors[0] } : {}) };
}

/** 서버가 켜질 때 한 번 돌리고 한 시간마다 다시 돈다. 타이머는 프로세스를 붙잡지 않는다 */
export function startPlazaSweep(db: DB, photoDir: string, log: (message: string) => void = console.log): void {
  const run = () => {
    try {
      const r = sweepPlaza(db, photoDir);
      if (r.orphans + r.strays + r.usageRows + r.nicknameHolds > 0) {
        log(
          `[sweep] 글에 붙지 않은 사진 ${r.orphans}, 남은 파일 ${r.strays}, 지난 사용량 ${r.usageRows}줄, 닉네임 묶음 ${r.nicknameHolds}줄 지움`,
        );
      }
      if (r.failed > 0) log(`[sweep] 사진 파일 ${r.failed}개를 지우지 못함: ${errorKind(r.error)}`);
    } catch (error) {
      log(`[sweep] 청소 실패: ${errorKind(error)}`);
    }
  };
  run();
  setInterval(run, SWEEP_INTERVAL_MS).unref();
}
