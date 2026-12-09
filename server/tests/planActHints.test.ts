import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 계획 고르기 칸 아래 작은 글자 (src/data/planActs.ts의 hint) — 오르는 능력치 하나만 보인다.
 * 피로도 줄("스트레칭 피로도 −2")은 낮을수록 좋다는 말처럼 읽혀서 뺐다 (GAME_SYSTEM 19절, 2026-12-10 오너 결정).
 * 활동 표는 앱 별칭(@/)을 타입으로 들여와 서버 검사가 바로 불러오지 못하므로 글로 읽는다 (surfaces 검사와 같은 방식).
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(path.join(HERE, '../../src/data/planActs.ts'), 'utf8');

/** 활동 한 줄: key·hint·fx */
const ROW = /^\s+(\w+): \{ key: '\w+'.*?hint: (null|\{ stat: '(\w+)', value: (-?\d+) \}), fx: \[(.*?)\], say/gm;

const acts = [...SOURCE.matchAll(ROW)].map((m) => ({
  key: m[1],
  hint: m[2] === 'null' ? null : { stat: m[3], value: Number(m[4]) },
  fx: [...m[5].matchAll(/\['(\w+)', (-?\d+)\]/g)].map((f) => [f[1], Number(f[2])] as const),
}));

describe('계획 고르기 칸의 작은 글자', () => {
  it('활동 표를 모두 읽었다', () => {
    expect(acts.map((a) => a.key)).toEqual(
      expect.arrayContaining(['run', 'walk', 'stretch', 'guitar', 'cook', 'meal', 'study', 'work', 'meet', 'rest', 'sleep', 'other']),
    );
  });

  it('피로도를 쓰지 않고, 오르는 능력치만 보인다', () => {
    for (const act of acts) {
      if (!act.hint) continue;
      expect(act.hint.stat, act.key).not.toBe('fatigue');
      expect(act.hint.value, act.key).toBeGreaterThan(0);
    }
  });

  it('작은 글자는 그 활동이 실제로 올리는 값이다 (이번 주 칩 어림값과 같다)', () => {
    for (const act of acts) {
      if (!act.hint) continue;
      expect(act.fx, act.key).toContainEqual([act.hint.stat, act.hint.value]);
    }
  });

  it('스트레칭은 회복 +1로 보인다', () => {
    expect(acts.find((a) => a.key === 'stretch')?.hint).toEqual({ stat: 'recovery', value: 1 });
  });
});
