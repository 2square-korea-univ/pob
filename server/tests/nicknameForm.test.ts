import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { keyboardInset } from '../../src/components/common/keyboardInset.js';
import { fieldLine, movedLine, restoreLabel, sheetTitle, waitLine } from '../../src/components/nickname/nicknameCopy.js';
import {
  canSendNickname,
  isTemporaryNickname,
  type NicknameAnswer,
  nicknameField,
  nicknameStart,
  typedNickname,
} from '../../src/components/nickname/nicknameForm.js';
import { josa, NICKNAME_PERIOD_MS, nicknameKey, type NicknameState, toward } from '../../packages/shared/src/index.js';

/** 닉네임 입력 칸 (src/components/nickname) — 무엇을 보이고 언제 낼 수 있는지. 서버 규칙은 nickname.test.ts */

const TEMP = '모험가384920';
const answers = (entries: Record<string, NicknameAnswer> = {}) =>
  new Map(Object.entries(entries).map(([name, answer]) => [nicknameKey(name), answer]));
const field = (input: string, got: Record<string, NicknameAnswer> = {}, current = TEMP) =>
  nicknameField(input, current, answers(got));

describe('입력 칸 상태', () => {
  it('빈 칸, 규칙에 안 맞음, 지금 닉네임은 서버에 묻지 않는다', () => {
    expect(field('')).toEqual({ kind: 'empty' });
    expect(field('   ')).toEqual({ kind: 'empty' });
    expect(field('눈')).toEqual({ kind: 'problem', message: '2~12자로 적어 주세요' });
    expect(field('가'.repeat(13))).toEqual({ kind: 'problem', message: '2~12자로 적어 주세요' });
    expect(field('별 빛')).toEqual({ kind: 'problem', message: '띄어쓰기는 빼 주세요' });
    expect(field(TEMP)).toEqual({ kind: 'same' });
  });

  it('모양이 맞으면 답이 올 때까지 확인하는 중이고, 온 답을 보인다', () => {
    expect(field('별빛')).toEqual({ kind: 'checking', name: '별빛' });
    for (const kind of ['available', 'taken', 'unknown'] as const) expect(field('별빛', { 별빛: kind })).toEqual({ kind });
  });

  it('늦게 온 답은 물어본 닉네임에만 붙는다', () => {
    const late = { 별빛: 'available' } as const;
    expect(field('별빛나', late)).toEqual({ kind: 'checking', name: '별빛나' });
    expect(field('별빛', late)).toEqual({ kind: 'available' });
  });

  it('영문 대소문자만 다르면 같은 답이고, 내 닉네임의 대소문자는 바꿀 수 있다', () => {
    expect(field('JIMIN', { jimin: 'taken' })).toEqual({ kind: 'taken' });
    expect(field('Jimin', {}, 'jimin')).toEqual({ kind: 'checking', name: 'Jimin' });
  });

  it('앞뒤 빈칸은 떼고 풀린 한글은 합쳐 보낸다', () => {
    expect(typedNickname(' 별빛 ')).toBe('별빛');
    expect(typedNickname('별빛'.normalize('NFD'))).toBe('별빛');
    expect(field('별빛'.normalize('NFD'), {}, '별빛')).toEqual({ kind: 'same' });
  });

  it('쓸 수 없는 것만 막는다 — 확인을 못 했거나 기다리는 중이면 낼 수 있다', () => {
    const can = (input: string, got: Record<string, NicknameAnswer> = {}) => canSendNickname(field(input, got));
    expect(can('별빛', { 별빛: 'available' })).toBe(true);
    expect(can('별빛', { 별빛: 'unknown' })).toBe(true);
    expect(can('별빛')).toBe(true);
    expect(can('별빛', { 별빛: 'taken' })).toBe(false);
    expect(can('')).toBe(false);
    expect(can('눈')).toBe(false);
  });

  it('지금 닉네임은 입력 칸으로 내지 않는다 ("그대로 쓰기"가 따로 있다)', () => {
    expect(canSendNickname({ kind: 'same' })).toBe(false);
  });

  it('상태마다 한 줄이 있어 자리 높이가 그대로다', () => {
    const lines = [field(''), field('눈'), field(TEMP), field('별빛'), ...(['available', 'taken', 'unknown'] as const).map((kind) => ({ kind }))].map(fieldLine);
    expect(lines.every((line) => line.length > 0 && !line.includes('\n'))).toBe(true);
    expect(new Set(lines).size).toBe(lines.length);
  });
});

describe('열 때 보일 것', () => {
  const now = Date.parse('2026-12-25T03:00:00.000Z');
  const day = NICKNAME_PERIOD_MS / 30;
  const start = (name: string, state?: Partial<NicknameState>) =>
    nicknameStart({ name, nicknameState: state && { pick: null, changedAt: null, previous: null, ...state } }, now);

  it('임시 닉네임이면 빈 칸, 띄어쓰기만 빠진 이름이면 그 이름을 넣어 둔다', () => {
    expect(isTemporaryNickname(TEMP)).toBe(true);
    for (const name of ['모험가', '모험가12345', '모험가1234567', '새모험가123456']) expect(isTemporaryNickname(name)).toBe(false);
    expect(start(TEMP, { pick: 'first' })).toEqual({ mode: 'pick', reason: 'first', name: TEMP, input: '' });
    expect(start('산길', { pick: 'moved' })).toEqual({ mode: 'pick', reason: 'moved', name: '산길', input: '산길' });
  });

  it('아직 고르지 않았으면 정하기, 골랐으면 바꾸기', () => {
    expect(sheetTitle(start(TEMP, { pick: 'moved' }))).toBe('닉네임 정하기');
    expect(sheetTitle(start(TEMP, { pick: 'first' }))).toBe('닉네임 정하기');
    expect(sheetTitle(start('별빛', {}))).toBe('닉네임 바꾸기');
  });

  it('바꾼 지 30일이 안 됐으면 기다리고, 묶여 있는 옛 닉네임으로 되돌릴 수 있다', () => {
    const changedAt = new Date(now - 10 * day).toISOString();
    const until = new Date(now + 20 * day).toISOString();
    expect(start('별빛', { changedAt, previous: { name: '산길', until } })).toEqual({
      mode: 'wait', name: '별빛', input: '', from: now + 20 * day, previous: '산길',
    });
    expect(start('별빛', { changedAt, previous: { name: '산길', until: new Date(now).toISOString() } })).toMatchObject({ mode: 'wait', previous: null });
    expect(start('별빛', { changedAt: new Date(now - 30 * day).toISOString() })).toEqual({ mode: 'change', name: '별빛', input: '' });
    expect(start('별빛')).toMatchObject({ mode: 'change' });
  });

  it('바꿀 수 있는 날은 기기 날짜로, 그날이면 시각까지', () => {
    const at = new Date(2027, 0, 24, 15, 30).getTime();
    expect(waitLine(at, new Date(2027, 0, 10, 9).getTime())).toBe('1월 24일부터 바꿀 수 있어요');
    expect(waitLine(at, new Date(2027, 0, 24, 9).getTime())).toBe('오늘 15시 30분부터 바꿀 수 있어요');
    expect(waitLine(at + 1, new Date(2027, 0, 24, 9).getTime())).toBe('오늘 15시 31분부터 바꿀 수 있어요');
  });
});

describe('으로·로', () => {
  it.each([
    ['별빛', '별빛으로'], ['달', '달로'], ['하루', '하루로'], ['바람_', '바람_으로'],
    ['모험가384920', '모험가384920으로'], ['모험가000001', '모험가000001로'], ['모험가000003', '모험가000003으로'], ['모험가000008', '모험가000008로'],
    ['jimin.run', 'jimin.run으로'], ['Haru', 'Haru로'], ['noel', 'noel로'], ['king', 'king으로'], ['ㅋㅋ', 'ㅋㅋ로'],
  ])('%s → %s', (name, expected) => {
    expect(toward(name)).toBe(expected);
  });

  it.each([
    ['별빛', '별빛과'], ['하늘', '하늘과'], ['바다', '바다와'], ['모험가384920', '모험가384920과'], ['모험가384922', '모험가384922와'],
    ['모험가384921', '모험가384921과'], ['Haru', 'Haru와'], ['jimin_', 'jimin_과'], ['daniel', 'daniel과'],
  ])('%s → %s', (name, expected) => {
    expect(josa(name, '과', '와')).toBe(expected);
  });

  it.each([['러닝 5km', '러닝 5km를'], ['수영 100m', '수영 100m를'], ['저녁 산책', '저녁 산책을'], ['모임 3', '모임 3을'],
    ['물 2L', '물 2L를'], ['물 500ml', '물 500ml를'], ['1800kcal', '1800kcal를'], ['몸무게 60kg', '몸무게 60kg을'], ['소금 5g', '소금 5g을'], ['갤럭시 5G', '갤럭시 5G를'], ['역기 60KG', '역기 60KG을']])(
    '계획 이름 %s → %s',
    (name, expected) => {
      expect(josa(name, '을', '를')).toBe(expected);
    },
  );

  it('화면 글에 붙는다', () => {
    expect(movedLine(TEMP)).toContain('지금은 모험가384920으로 보여요');
    expect(restoreLabel('물결')).toBe('물결로 되돌리기');
  });
});

describe('웹 키보드가 가린 높이', () => {
  const view = { layoutHeight: 844, height: 844, offsetTop: 0, scale: 1 };
  it('보이는 창이 줄어든 만큼이고, 브라우저가 이미 밀어 올린 만큼은 뺀다', () => {
    expect(keyboardInset(view)).toBe(0);
    expect(keyboardInset({ ...view, height: 508 })).toBe(336);
    expect(keyboardInset({ ...view, height: 508, offsetTop: 200 })).toBe(136);
    expect(keyboardInset({ ...view, height: 508, offsetTop: 400 })).toBe(0);
  });

  it('브라우저 막대나 손가락 확대는 키보드가 아니다', () => {
    expect(keyboardInset({ ...view, height: 760 })).toBe(0);
    expect(keyboardInset({ ...view, height: 422, scale: 2 })).toBe(0);
  });
});

describe('시행일', () => {
  it('닉네임 화면은 바뀐 약관이 시행됐을 때만 그린다 — 프로필의 상태를 바로 읽지 않고 useNicknameState로만', () => {
    const src = path.resolve(import.meta.dirname, '../../src');
    const readers = fs
      .readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && fs.readFileSync(path.join(src, file), 'utf8').includes('nicknameState'));
    expect(readers.sort()).toEqual([
      'api/nicknameGuard.ts', // 늦게 온 옛 값 막기
      'components/nickname/nicknameForm.ts', // 이미 연 시트의 첫 상태
      'components/nickname/useNicknameState.ts',
      'state/AppState.tsx', // 정한 뒤 프로필에 적기
      'state/login.ts', // 들어간 계정에 닉네임이 있는지
    ]);
    expect(fs.readFileSync(path.join(src, 'components/nickname/useNicknameState.ts'), 'utf8')).toContain('inForce ? profile.nicknameState : undefined');
  });
});
