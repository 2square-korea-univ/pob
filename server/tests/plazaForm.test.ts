import { describe, expect, it } from 'vitest';

import { PLAZA_REPORT_CHOICES, isWebLink, type PlazaPhoto, type PlazaPost, type PlazaProblem } from '../../packages/shared/src/index.js';
import { radioAfterKey } from '../../src/components/plaza/choiceKeys.js';
import { photoSource } from '../../src/components/plaza/photoSource.js';
import { ownerNotes, photoPillLabel, photoStateLabel, sentToast, stateLabel } from '../../src/components/plaza/plazaText.js';
import {
  type ReportForm,
  REPORT_NOTE,
  reasonsFor,
  reportButtonLabel,
  reportDone,
  withTarget,
} from '../../src/components/plaza/reportForm.js';
import { type WriteForm, checkForm, emptyForm } from '../../src/components/plaza/writeForm.js';

/** 광장 글쓰기·신고 화면의 규칙과 글 (src/components/plaza/*) — 서버와 같은 규칙으로 미리 알려 주는지, 쓴 사람에게만 할 말을 맞게 하는지 */

const used = (p: Partial<WriteForm> = {}): WriteForm => ({
  ...emptyForm('used', '서울 마포구'),
  hobbyId: 'guitar',
  title: '입문용 통기타',
  body: '케이스도 같이 드려요',
  contact: '쪽지로 연락 주세요',
  price: '50000',
  ...p,
});

/** write.tsx가 문제 줄에 붙이는 React key */
const keyOf = (p: PlazaProblem) => `${p.kind}-${'what' in p ? p.what : p.word}`;
const words = (form: WriteForm) => checkForm(form).problems.flatMap((p) => ('word' in p ? [p.word] : []));

describe('글쓰기 검사: 연락 칸', () => {
  it('문제없는 글은 그대로 보낼 수 있다', () => {
    const check = checkForm(used());
    expect(check.missing).toBeNull();
    expect(check.problems).toEqual([]);
    expect(check.draft?.contact).toBe('쪽지로 연락 주세요');
  });

  it('연락 칸의 금지 낱말은 모든 글에서, 금지 품목은 사고파는 글에서만 알려 준다', () => {
    expect(words(used({ contact: '조건만남 문의' }))).toEqual(['조건만남']);
    expect(words(used({ contact: '담배도 있어요' }))).toEqual(['담배']);
    const meetup = { ...emptyForm('meetup', '서울 마포구'), title: '같이 달려요', body: '천천히 달려요' };
    expect(words({ ...meetup, contact: '조건만남 문의' })).toEqual(['조건만남']);
    expect(words({ ...meetup, contact: '담배도 있어요' })).toEqual([]);
  });

  it.each([
    ['전화번호', '010-1234-5678'],
    ['오픈채팅', 'https://open.kakao.com/o/abcdef'],
    ['계좌', '국민은행 123456-78-901234'],
  ])('%s는 연락 칸에서는 막지 않고 본문에서는 막는다', (_name, value) => {
    expect(checkForm(used({ contact: value })).problems).toEqual([]);
    expect(checkForm(used({ body: value })).problems.map((p) => p.kind)).toContain('contact_in_text');
  });

  it('같은 낱말이 제목·본문·연락 칸에 다 있어도 한 번만 나온다 (key가 겹치지 않는다)', () => {
    const { problems } = checkForm(
      used({ title: '담배 도박', body: '담배 도박 010-1234-5678', contact: '담배 도박 010-1234-5678' }),
    );
    const keys = problems.map(keyOf);
    expect(keys.sort()).toEqual(['banned_item-담배', 'banned_word-도박', 'contact_in_text-phone']);
  });
});

const photo = (p: Partial<PlazaPhoto> = {}): PlazaPhoto => ({ id: 'p1', path: '/plaza/photos/p1', width: 4, height: 3, ...p });
const post = (p: Partial<PlazaPost> = {}): PlazaPost => ({
  id: 'post-1',
  kind: 'used',
  hobbyId: 'guitar',
  region: '서울 마포구',
  title: '입문용 통기타',
  body: '케이스도 같이 드려요',
  photos: [],
  detail: { kind: 'used', price: 50_000 },
  state: 'open',
  author: { name: '모험가', isMine: true },
  createdAt: '2026-12-25T00:00:00.000Z',
  updatedAt: '2026-12-25T00:00:00.000Z',
  ...p,
});

const PENDING_NOTE = '사진은 운영자가 확인하면 모두에게 보여요.';
const TAKEN_DOWN_NOTE = '광장 규칙에 맞지 않아 운영자가 내렸어요. 나만 볼 수 있어요.';

describe('글의 이름표와 쓴 사람에게 하는 말', () => {
  it('내린 글은 검토 중과 다르게 부른다', () => {
    expect(stateLabel(post())).toBeNull();
    expect(stateLabel(post({ state: 'reviewing' }))).toBe('검토 중');
    expect(stateLabel(post({ state: 'reviewing', takenDown: true }))).toBe('내린 글');
    expect(stateLabel(post({ state: 'closed' }))).toBe('판매 완료');
    expect(stateLabel(post({ state: 'closed', kind: 'meetup' }))).toBe('마감');
  });

  it('카드 사진 위 알약은 하나 — 글의 상태가 먼저, 그다음 첫 사진이 확인 중인지', () => {
    expect(photoPillLabel(post({ photos: [photo()] }))).toBeNull();
    expect(photoPillLabel(post({ photos: [photo({ pending: true })] }))).toBe('확인 중');
    expect(photoPillLabel(post({ photos: [photo(), photo({ id: 'p2', pending: true })] }))).toBeNull();
    expect(photoPillLabel(post({ photos: [photo({ pending: true })], state: 'reviewing' }))).toBe('검토 중');
  });

  it('확인 중인 사진과 내린 사진을 한 줄씩 알려 준다', () => {
    expect(ownerNotes(post({ photos: [photo()] }))).toEqual([]);
    expect(ownerNotes(post({ photos: [photo(), photo({ id: 'p2', pending: true })] }))).toEqual([PENDING_NOTE]);
    expect(ownerNotes(post({ rejectedPhotos: 2 }))).toEqual(['광장에 맞지 않는 사진 2장을 내렸어요.']);
    expect(ownerNotes(post({ photos: [photo({ pending: true })], rejectedPhotos: 1 }))).toEqual([
      PENDING_NOTE,
      '광장에 맞지 않는 사진 1장을 내렸어요.',
    ]);
  });

  it('나만 볼 수 있는 글에서는 사진이 모두에게 보인다고 하지 않는다', () => {
    const photos = [photo({ pending: true })];
    expect(ownerNotes(post({ photos, state: 'reviewing' }))).toEqual([
      '신고가 쌓여 운영자가 살펴보는 중이에요. 그동안은 나만 볼 수 있어요.',
    ]);
    expect(ownerNotes(post({ photos, state: 'reviewing', takenDown: true, rejectedPhotos: 1 }))).toEqual([
      TAKEN_DOWN_NOTE,
      '광장에 맞지 않는 사진 1장을 내렸어요.',
    ]);
  });

  it('닫은 글의 사진은 더 확인하지 않으니 기다리라고 하지 않는다', () => {
    const waiting = photo({ pending: true });
    const closed = post({ photos: [waiting], state: 'closed' });
    expect(ownerNotes(closed)).toEqual([]);
    expect(photoStateLabel(closed, waiting)).toBeNull();
    expect(photoStateLabel(post({ photos: [waiting] }), waiting)).toBe('확인 중');
    expect(photoStateLabel(post({ photos: [photo()] }), photo())).toBeNull();
  });

  it('올린 뒤의 토스트: 확인 중인 사진이 있을 때만 사진 이야기를 한다', () => {
    const waiting = post({ photos: [photo({ pending: true })] });
    expect(sentToast(waiting, false)).toBe('광장에 올렸어요. 사진은 확인한 뒤에 모두에게 보여요.');
    expect(sentToast(waiting, true)).toBe('고친 글을 올렸어요. 새 사진은 확인한 뒤에 모두에게 보여요.');
    expect(sentToast(post({ photos: [photo()] }), false)).toBe('광장에 올렸어요. 글을 올려도 경험치는 그대로예요.');
    expect(sentToast(post(), true)).toBe('고친 글을 올렸어요.');
  });
});

describe('신고 시트', () => {
  const form = (p: Partial<ReportForm> = {}): ReportForm => ({ target: 'post', reason: null, block: false, ...p });

  it('고를 이유는 서버가 받는 목록 그대로다', () => {
    for (const target of ['post', 'person', 'ad'] as const) expect(reasonsFor(target)).toEqual(PLAZA_REPORT_CHOICES[target]);
  });

  it('쓴 사람으로 바꾸면 그쪽에 없는 이유만 비우고, 차단은 그대로 둔다', () => {
    expect(withTarget(form({ reason: 'banned', block: true }), 'person')).toEqual(form({ target: 'person', block: true }));
    expect(withTarget(form({ reason: 'spam' }), 'person')).toEqual(form({ target: 'person', reason: 'spam' }));
  });

  it('단추는 보낼 것을 그대로 말한다 (신고만·차단만·둘 다)', () => {
    expect(reportButtonLabel(form({ reason: 'spam' }))).toBe('신고하기');
    expect(reportButtonLabel(form({ block: true }))).toBe('차단하기');
    expect(reportButtonLabel(form({ reason: 'spam', block: true }))).toBe('신고하고 차단하기');
  });

  it('보낸 뒤: 글을 신고했거나 차단했으면 떠나고, 사람만 신고했거나 차단에 실패하면 남는다', () => {
    expect(reportDone('post', 'none')).toEqual({ toast: '신고를 받았어요. 운영자가 살펴볼게요.', leave: true });
    expect(reportDone('person', 'none')).toEqual({ toast: '신고를 받았어요. 운영자가 살펴볼게요.', leave: false });
    for (const target of ['post', 'person'] as const) {
      expect(reportDone(target, 'done')).toEqual({ toast: '신고하고 차단했어요. 이제 서로의 글이 보이지 않아요.', leave: true });
      expect(reportDone(target, 'failed')).toEqual({ toast: '신고는 받았어요. 차단은 하지 못했어요. 다시 해 주세요.', leave: false });
    }
  });

  it('누가 신고했는지는 글과 사람 신고에서 모두 알려 준다', () => {
    expect(REPORT_NOTE.post).toContain('누가 신고했는지는 알리지 않아요.');
    expect(REPORT_NOTE.person).toContain('누가 신고했는지는 알리지 않아요.');
  });
});

describe('광장 사진을 부르는 법', () => {
  const API = 'https://example.com/api';

  it('확인한 사진은 토큰 없이, 확인 중인 내 사진은 토큰을 주소가 아니라 머리글에 싣는다', () => {
    expect(photoSource(API, photo(), 'my-token')).toEqual({ uri: `${API}/plaza/photos/p1` });
    expect(photoSource(API, photo({ pending: true }), 'my-token')).toEqual({
      uri: `${API}/plaza/photos/p1`,
      headers: { Authorization: 'Bearer my-token' },
    });
  });

  it('토큰을 아직 읽지 못했으면 확인 중인 사진은 부르지 않는다', () => {
    expect(photoSource(API, photo({ pending: true }), null)).toBeNull();
    expect(photoSource(API, photo(), null)).not.toBeNull();
  });
});

describe('연결할 주소가 있는 광고인지', () => {
  it('앞 버전 서버가 주는 빈 주소와 깨진 주소, 웹이 아닌 주소는 버린다', () => {
    for (const url of [null, undefined, '', ' ', 'example.com', 'https://', 'javascript:alert(1)', 'tel:010', 'haru://x']) {
      expect(isWebLink(url), String(url)).toBe(false);
    }
    for (const url of ['https://example.com', 'http://example.com/a?b=1#c', 'https://예시.한국/신발']) expect(isWebLink(url), url).toBe(true);
  });
});

describe('하나만 고르는 알약의 웹 키보드', () => {
  it('화살표는 옆으로 옮기고 끝에서 돌아온다. 스페이스는 그 자리를 고른다', () => {
    expect(['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', ' '].map((k) => radioAfterKey(k, 0, 3))).toEqual([1, 1, 2, 2, 0]);
    expect([radioAfterKey('ArrowDown', 2, 3), radioAfterKey('ArrowUp', 2, 3)]).toEqual([0, 1]);
  });

  it('다루지 않는 키와 묶음 밖에서 온 키는 그대로 둔다', () => {
    for (const key of ['Tab', 'Enter', 'Escape', 'a']) expect(radioAfterKey(key, 1, 3), key).toBeNull();
    expect(radioAfterKey('ArrowDown', -1, 3)).toBeNull();
  });
});
