import type { DB } from '../db/index.js';
import { addUsage, kstDay, SERVICE, usageOf } from '../usage.js';
import type { StatDecider, StatDecision } from './jev/decider.js';

/**
 * OpenAI 비용 상한 (2026-12-10 오너 결정). 하루는 한국 시간 자정에 새로 시작한다.
 *
 * - 사람당: 하루에 기록 recordsPerUser건까지 OpenAI로 보낸다 (번역·능력치 결정이 한 건). 그다음부터 그날 끝까지
 *   그 사람의 기록은 번역 묶음(맞는 씨앗이 없으면 문장표)과 키워드 엔진으로 간다 — 과금 없음.
 * - 서비스 전체: 그날 OpenAI 응답의 비용(토큰 수 × 모델 단가, openai/pricing.ts)을 더해 dailyMicroUsd에 닿으면
 *   그날 끝까지 모든 기록을 같은 길로 보낸다.
 *
 * 건수는 보내기 전에 센다(넘으면 보내지 않는다). 돈은 응답이 온 뒤에 더하므로, 상한에 닿는 순간 이미 나가 있던
 * 몇 건(한 건에 약 $0.01)만큼 넘을 수 있다. 건수·돈은 daily_usage에 있어 서버를 다시 켜도 그날 값이 이어진다.
 * 화면에는 상한을 알리지 않는다 — 결과는 평소 모양으로 나온다.
 */

export interface OpenAiBudgetLimits {
  /** 사람당 하루 OpenAI 기록 수 */
  recordsPerUser: number;
  /** 서비스 전체 하루 OpenAI 비용 (µ$, 마이크로달러) */
  dailyMicroUsd: number;
}

export type BudgetVerdict = { allowed: true } | { allowed: false; reason: 'user' | 'service' };

export class OpenAiBudget {
  private warnedDay: string | null = null;

  constructor(
    private db: DB,
    readonly limits: OpenAiBudgetLimits,
    private now: () => number = Date.now,
    private log: (message: string) => void = (m) => console.warn(m),
  ) {}

  today(): string {
    return kstDay(this.now());
  }

  /** 오늘 서비스 전체가 OpenAI에 쓴 돈 (µ$) */
  spentToday(): number {
    return usageOf(this.db, this.today(), SERVICE, 'openai_micro_usd');
  }

  /** 오늘 이 사람이 OpenAI로 보낸 기록 수 */
  recordsToday(userId: string): number {
    return usageOf(this.db, this.today(), userId, 'openai_records');
  }

  /**
   * 기록 한 건을 OpenAI로 보내도 되는지. 되면 그 사람의 오늘 건수에 하나를 더한다 — 확인과 더하기가 한 트랜잭션이라
   * 동시에 온 기록도 상한을 넘지 않는다 (better-sqlite3는 동기라 트랜잭션 안에서 끼어들 수 없다).
   */
  admit(userId: string): BudgetVerdict {
    const day = this.today();
    const verdict = this.db.transaction((tx): BudgetVerdict => {
      const db = tx as unknown as DB;
      if (usageOf(db, day, SERVICE, 'openai_micro_usd') >= this.limits.dailyMicroUsd) {
        return { allowed: false, reason: 'service' };
      }
      if (usageOf(db, day, userId, 'openai_records') >= this.limits.recordsPerUser) {
        return { allowed: false, reason: 'user' };
      }
      addUsage(db, day, userId, 'openai_records', 1);
      return { allowed: true };
    });
    if (!verdict.allowed && verdict.reason === 'service' && this.warnedDay !== day) {
      this.warnedDay = day;
      this.log(
        `[budget] 오늘(${day}, 한국 시간) OpenAI 비용이 하루 상한 $${(this.limits.dailyMicroUsd / 1e6).toFixed(2)}에 닿았다 — ` +
          '자정까지 모든 기록을 번역 묶음·키워드 엔진으로 보낸다',
      );
    }
    return verdict;
  }

  /** OpenAI 응답 한 번의 비용을 오늘 서비스 전체 사용액에 더한다 (클라이언트가 응답마다 부른다) */
  spend(microUsd: number): void {
    addUsage(this.db, this.today(), SERVICE, 'openai_micro_usd', Math.max(0, Math.round(microUsd)));
  }
}

/** 상한에 걸린 기록의 능력치 — 결정기를 부르지 않고 키워드 엔진 값을 쓴다 (기록 종류는 원문 규칙) */
export class BudgetCappedStatDecider implements StatDecider {
  readonly recipients = [];

  async decide(): Promise<StatDecision> {
    return { statDeltas: null, record: { decidedBy: 'fallback', fallbackReason: 'budget' }, kind: null };
  }
}
