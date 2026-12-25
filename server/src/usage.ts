import { and, eq, gte, lt, sql } from 'drizzle-orm';

import type { DB } from './db/index.js';
import { dailyUsage } from './db/schema.js';

/**
 * 하루 사용량 (daily_usage) — 하루는 한국 시간 자정에 새로 시작한다. 서버 프로세스의 시간대와 상관없이 같다.
 * OpenAI 비용 상한(llm/budget.ts), 광장 사진 하루 용량(plaza/routes.ts), 셀카 캐릭터 하루 비용(avatar/routes.ts)이 센다.
 */

export type UsageKind = 'openai_records' | 'openai_micro_usd' | 'plaza_photo_bytes' | 'avatar_micro_usd';

/** 서비스 전체를 세는 subject (사용자 id 자리) */
export const SERVICE = '*';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 한국 시간 날짜 yyyy-mm-dd (한국은 서머타임이 없어 +9시간이면 된다) */
export function kstDay(nowMs: number): string {
  return new Date(nowMs + KST_OFFSET_MS).toISOString().slice(0, 10);
}

export function usageOf(db: DB, day: string, subject: string, kind: UsageKind): number {
  const row = db
    .select({ amount: dailyUsage.amount })
    .from(dailyUsage)
    .where(and(eq(dailyUsage.day, day), eq(dailyUsage.subject, subject), eq(dailyUsage.kind, kind)))
    .get();
  return row?.amount ?? 0;
}

export function addUsage(db: DB, day: string, subject: string, kind: UsageKind, amount: number): void {
  if (amount <= 0) return;
  const now = new Date().toISOString();
  db.insert(dailyUsage)
    .values({ day, subject, kind, amount, updatedAt: now })
    .onConflictDoUpdate({
      target: [dailyUsage.day, dailyUsage.subject, dailyUsage.kind],
      set: { amount: sql`${dailyUsage.amount} + ${amount}`, updatedAt: now },
    })
    .run();
}

/** 이 날짜부터 오늘까지 서비스 전체 합 (이번 달 비용) */
export function usageSince(db: DB, fromDay: string, kind: UsageKind): number {
  const row = db
    .select({ total: sql<number | null>`sum(${dailyUsage.amount})` })
    .from(dailyUsage)
    .where(and(gte(dailyUsage.day, fromDay), eq(dailyUsage.subject, SERVICE), eq(dailyUsage.kind, kind)))
    .get();
  return row?.total ?? 0;
}

/** 이 날짜보다 오래된 행을 지운다 (상한은 오늘만 본다) */
export function pruneUsage(db: DB, beforeDay: string): number {
  return db.delete(dailyUsage).where(lt(dailyUsage.day, beforeDay)).run().changes;
}
