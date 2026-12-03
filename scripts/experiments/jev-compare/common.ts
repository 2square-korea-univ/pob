import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { StatKey } from '../../../packages/shared/src/index.js';

export const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(SCRIPT_DIR, '../../..');
export const RUN_NAME = process.env.JEV_RUN_NAME ?? 'jev-vs-claude-2026-12-03';
export const OUT_DIR = path.join(REPO_ROOT, 'docs/experiments', RUN_NAME);

/** 세 방식 모두 같은 날짜·프로필로 돌려야 비교가 공정하다 */
export const EXPERIMENT_DATE = '2026-12-03';
export const PROFILE = {
  displayName: '모험가',
  level: 12,
  className: '탐험가',
  streakDays: 7,
} as const;

export const STAT_KEYS: StatKey[] = [
  'health',
  'intellect',
  'emotion',
  'social',
  'will',
  'recovery',
  'luck',
  'fatigue',
];

export const STAT_LABELS_KO: Record<StatKey, string> = {
  health: '체력',
  intellect: '지성',
  emotion: '감성',
  social: '사교',
  will: '의지',
  recovery: '회복',
  luck: '행운',
  fatigue: '피로도',
};

export type StatVector = Record<StatKey, number>;

export function emptyVector(): StatVector {
  return { health: 0, intellect: 0, emotion: 0, social: 0, will: 0, recovery: 0, luck: 0, fatigue: 0 };
}

export function outPath(...parts: string[]): string {
  return path.join(OUT_DIR, ...parts);
}

export function writeJson(file: string, data: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

export function readJsonIfExists<T>(file: string): T | undefined {
  return existsSync(file) ? readJson<T>(file) : undefined;
}

/** `--ids r01,r02` 같은 CLI 인자를 읽는다 */
export function argValue(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

export function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}
