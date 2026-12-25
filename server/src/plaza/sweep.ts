import { and, eq, inArray, isNull, lt } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import type { DB } from '../db/index.js';
import { plazaPhotos, plazaRejectedPhotos } from '../db/schema.js';
import { errorKind } from '../ops/safeLog.js';
import { kstDay, pruneUsage } from '../usage.js';
import { photoExtension } from './photos.js';

/**
 * 광장 사진 파일과 그 청소 (2026-12-10). 청소는 서버가 켜질 때 한 번, 그 뒤 SWEEP_INTERVAL_MS마다 돈다.
 *
 * 파일 이름은 운영자가 확인한 사진만 `<id>.jpg`이고, 확인 전에는 `<id>.jpg.pending`이다. 누가 볼 수 있는지는
 * plaza_photos.review가 정한다(plaza/routes.ts). 이름은 되돌리기에 대비한 것이다 — 사진 확인을 모르는 앞 버전은
 * `<id>.jpg`를 찾아 누구에게나 주므로, 그 버전으로 되돌려도 확인 전 사진은 열리지 않는다. 내린 사진은 파일이 남아도
 * plaza_photos에 줄이 없어서, 그 버전이 새로 받는 사진은 DB가 거절해서(db/index.ts) 열리지 않는다.
 *
 * - 글에 붙지 않은 사진: 글을 쓰다 그만두면 올린 사진이 남는다. 올린 지 ORPHAN_PHOTO_MS가 지나면 줄과 파일을 지운다.
 *   글쓰기 화면을 하루 넘게 열어 두는 일은 드물고, 그래도 지워졌으면 글을 올릴 때 사진을 다시 고르면 된다.
 * - 남은 파일: 내린 사진(plaza_rejected_photos)의 파일이 그때 안 지워졌으면 바로 다시 지운다. 줄이 없는 파일은 STRAY_FILE_MS보다
 *   오래된 것만 지운다(올리기는 파일을 쓰고 바로 줄을 넣으므로 그 사이에 걸리지 않게). 글을 내리거나 사람을 정지한 것은
 *   사진을 내린 것이 아니다 — 그 사진은 줄이 그대로라 지우지 않는다.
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

/** 확인한 사진의 자리 — 앞 버전 서버도 여기서 찾는다 */
function shownPath(photoDir: string, row: PhotoRow): string {
  return path.join(photoDir, `${row.id}.${photoExtension(row.mime as 'image/jpeg' | 'image/png')}`);
}
/** 확인 전 사진의 자리 */
const heldPath = (photoDir: string, row: PhotoRow) => `${shownPath(photoDir, row)}.pending`;

/** 새로 올린 사진을 확인 전 자리에 쓴다 */
export function writePhotoFile(photoDir: string, row: PhotoRow, bytes: Uint8Array): void {
  fs.mkdirSync(photoDir, { recursive: true });
  fs.writeFileSync(heldPath(photoDir, row), bytes);
}

/** 사진 파일이 있는 자리. 없으면 null */
export function findPhotoFile(photoDir: string, row: PhotoRow): string | null {
  return [shownPath(photoDir, row), heldPath(photoDir, row)].find((file) => fs.existsSync(file)) ?? null;
}

/** 확인했다 — 확인한 자리로 옮긴다. 파일이 없으면 false */
export function showPhotoFile(photoDir: string, row: PhotoRow): boolean {
  if (fs.existsSync(heldPath(photoDir, row))) fs.renameSync(heldPath(photoDir, row), shownPath(photoDir, row));
  return fs.existsSync(shownPath(photoDir, row));
}

/** 사진 파일을 지우고 못 지운 사진 수를 돌려준다. 하나가 안 지워져도 나머지는 지운다 */
export function tryRemovePhotoFiles(photoDir: string, rows: PhotoRow[]): { left: number; error?: unknown } {
  const errors: unknown[] = [];
  for (const row of rows) {
    try {
      for (const file of [shownPath(photoDir, row), heldPath(photoDir, row)]) {
        if (fs.statSync(file, { throwIfNoEntry: false })) fs.rmSync(file, { force: true });
      }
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
  const names = (row: PhotoRow) => [shownPath(photoDir, row), heldPath(photoDir, row)].map((file) => path.basename(file));
  const namesIn = (table: typeof plazaPhotos | typeof plazaRejectedPhotos) =>
    new Set(db.select({ id: table.id, mime: table.mime }).from(table).all().flatMap(names));
  const kept = namesIn(plazaPhotos);
  const rejected = namesIn(plazaRejectedPhotos);
  if (!fs.existsSync(photoDir)) return [];
  return fs.readdirSync(photoDir).filter((name) => {
    if (kept.has(name) || !/^[0-9a-f-]{36}\.(jpg|png)(\.pending)?$/.test(name)) return false;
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

/** 확인 전 사진이 확인한 자리에 있으면 옮긴다 — 사진 확인이 생기기 전이나 앞 버전으로 되돌린 동안 올라온 것 */
function holdPendingFiles(db: DB, photoDir: string): { held: number; errors: unknown[] } {
  const errors: unknown[] = [];
  let held = 0;
  const rows = db.select({ id: plazaPhotos.id, mime: plazaPhotos.mime }).from(plazaPhotos).where(eq(plazaPhotos.review, 'pending')).all();
  for (const row of rows) {
    try {
      if (!fs.existsSync(shownPath(photoDir, row))) continue;
      fs.renameSync(shownPath(photoDir, row), heldPath(photoDir, row));
      held += 1;
    } catch (error) {
      errors.push(error);
    }
  }
  return { held, errors };
}

export interface SweepResult {
  orphans: number;
  /** 확인 전 자리로 옮긴 사진 */
  held: number;
  /** 지운 남은 파일 */
  strays: number;
  usageRows: number;
  /** 옮기거나 지우지 못한 파일. 다음 청소에서 다시 한다 */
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
  const { held, errors } = holdPendingFiles(db, photoDir);
  if (orphanFiles.left > 0) errors.push(...Array<unknown>(orphanFiles.left).fill(orphanFiles.error));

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
  return { orphans: orphanRows.length, held, strays, usageRows, failed: errors.length, ...(errors.length > 0 ? { error: errors[0] } : {}) };
}

/** 서버가 켜질 때 한 번 돌리고 한 시간마다 다시 돈다. 타이머는 프로세스를 붙잡지 않는다 */
export function startPlazaSweep(db: DB, photoDir: string, log: (message: string) => void = console.log): void {
  const run = () => {
    try {
      const r = sweepPlaza(db, photoDir);
      if (r.orphans + r.strays + r.usageRows > 0) {
        log(`[sweep] 글에 붙지 않은 사진 ${r.orphans}, 남은 파일 ${r.strays}, 지난 사용량 ${r.usageRows}줄 지움`);
      }
      if (r.held > 0) log(`[sweep] 확인 전 사진 ${r.held}장을 확인 전 자리로 옮김`);
      if (r.failed > 0) log(`[sweep] 사진 파일 ${r.failed}개를 옮기거나 지우지 못함: ${errorKind(r.error)}`);
    } catch (error) {
      log(`[sweep] 청소 실패: ${errorKind(error)}`);
    }
  };
  run();
  setInterval(run, SWEEP_INTERVAL_MS).unref();
}
