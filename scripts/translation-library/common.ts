/**
 * 번역 묶음(translation library) 만들기 스크립트들이 함께 쓰는 것.
 * 작업 폴더(--work)는 git 밖에 둔다 — 배치 요청·응답 원본, 씨앗 후보가 들어간다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(SCRIPT_DIR, '../..');

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function workDir(): string {
  const dir = arg('work');
  if (!dir) throw new Error('--work <작업 폴더>가 필요합니다 (git 밖)');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** 키는 OPENAI_API_KEY 환경변수나 server/.env에서 읽고 어디에도 쓰지 않는다 */
export function apiKey(): string {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  const envFile = path.join(REPO_ROOT, 'server/.env');
  if (existsSync(envFile)) {
    const line = readFileSync(envFile, 'utf8')
      .split('\n')
      .find((l) => l.startsWith('OPENAI_API_KEY='));
    const value = line?.slice('OPENAI_API_KEY='.length).trim();
    if (value) return value;
  }
  throw new Error('OPENAI_API_KEY가 없습니다 (환경변수나 server/.env)');
}

export function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

export function writeJson(file: string, data: unknown) {
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export function readJsonl<T>(file: string): T[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as T);
}

/** 씨앗 기록 하나 */
export interface Seed {
  /** s0001 같은 id */
  id: string;
  /** 씨앗을 만들 때의 분류 (출근, 러닝, 감정 한 줄 …) */
  category: string;
  text: string;
  /** 씨앗 생성 모델이 고른 핵심 낱말 (기록에 나온 그대로) */
  keywords: string[];
}

/** 배치 한 판의 요청 하나 — custom_id로 씨앗·변주를 되찾는다 */
export interface VariantPlan {
  customId: string;
  seedId: string;
  variant: number;
  opening: string;
  props: string[];
  /** 같은 씨앗의 앞 판 결과 제목 (최근 이야기로 넣은 것) */
  recentTitles: string[];
}

export const usd = (micro: number, digits = 2) => `$${(micro / 1e6).toFixed(digits)}`;
