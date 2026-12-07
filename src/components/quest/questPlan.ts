/**
 * 퀘스트 "계획에 넣기" (docs/GAME_SYSTEM.md 19절) — 퀘스트 카드가 계획 목록에서 그 퀘스트 계획을 찾고 언제인지 적는다.
 */
import { clockLabel, WEEKDAY, weekdayIndex } from '@/components/plan/model';
import type { Plan } from '../../../packages/shared/src';

/** 이 퀘스트로 넣은, 아직 하지 않은 계획 (오늘부터, 가장 이른 것) */
export function questPlanFor(plans: readonly Plan[], questId: string, today: string): Plan | null {
  return (
    plans
      .filter((p) => p.questId === questId && p.status === 'planned' && p.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin)[0] ?? null
  );
}

/** "목 19시" — 오늘이면 "오늘 19시" */
export function questPlanWhen(plan: Pick<Plan, 'date' | 'startMin'>, today: string): string {
  const day = plan.date === today ? '오늘' : WEEKDAY[weekdayIndex(plan.date)];
  return `${day} ${clockLabel(plan.startMin)}`;
}
