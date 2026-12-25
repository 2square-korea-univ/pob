import { HOBBIES } from '../../../packages/shared/src/index.js';

/**
 * 계획 이름이 기록에 "한 일"로 적혔는지 (docs/GAME_SYSTEM.md 20절). 서버 안에서 글자로만 본다.
 *
 * 틀리게 이으면 하지 않은 계획이 끝난 것으로 사라지고 되돌릴 수 없다. 못 이으면 계획 탭이 한 번 물을 뿐이다. 그래서 막을
 * 말을 늘어놓지 않고, 이름 바로 뒤에 "했다·다녀왔다"가 오는 모양만 받는다 ("병원 예약했다"는 병원에 간 것이 아니다).
 */

/** 이름 앞의 때 ("저녁 방 청소") */
const LEADING_WHEN = /^(?:(?:오늘|내일|모레|이따가?|아침|점심|저녁|밤|새벽|오전|오후|주말)(?:에|엔)?\s+)+/;
/** 이름 뒤의 할 말 ("치과 가기", "스쿼시 치러 갑니다", "방 청소할 거야") */
const TRAILING_INTENT =
  /\s*(?:을|를|에)?\s*(?:하러|치러|타러|보러)?\s*(?:(?:하|가|보|치|타|다녀오)기|(?:할|갈)\s?(?:거야?|게|것|예정)|갑니다|가요|가는\s?중|(?:가|해)야\s?(?:함|지|해|돼))[.!~\s]*$/;
const AMOUNT = String.raw`\d+(?:\.\d+)?\s*(?:km|킬로|시간\s*반|시간|분|보|번|회|세트|게임|판|장|쪽|페이지)(?:\s*(?:정도|쯤|동안))?`;
const TRAILING_AMOUNT = new RegExp(String.raw`\s*${AMOUNT}\s*$`, 'i');

/** 이름 뒤에 바로 이어지는 "한 일" 말 */
const DONE_NEXT = [
  '(?:장|학원)?(?:을|를|에|도|까지|에서)?\\s*(?:',
  // 러닝 5km 했다 · 병원 다녀왔다 · 스쿼시 치고 왔다 ("했어야"·"했으면"·"했다고"는 한 일이 아니다)
  `(?:${AMOUNT}\\s*)*(?:갔다|다녀|하고|치고|타고|보고)?\\s*(?:했|쳤|탔|봤|갔|왔|뛰었|마쳤|끝냈|끝났)(?!어야|으면|을|던|다고|다는|대)`,
  `|(?:${AMOUNT}\\s*)*(?:갔다|다녀|하고|치고|타고|보고)?\\s*(?:함|옴|끝|완료)(?:했|(?![가-힣]))`,
  // 러닝하고 잤다 ("하고 싶다"·"하고 있다"는 아니다)
  `|(?:${AMOUNT}\\s*)*(?:하고|치고|타고|보고)(?![가-힣])(?!\\s*(?:싶|있))`,
  // 러닝 5km
  `|(?:${AMOUNT}\\s*)+(?:$|[.,!~\\n])`,
  ')',
].join('');

/** 견줄 이름 — 때·잰 것·할 말을 떼고, 취미로 끝나면 그 취미 말만 ("은하코트 스쿼시" → "스쿼시") */
function coreOf(title: string): string {
  const core = title.trim().replace(TRAILING_INTENT, '').replace(TRAILING_AMOUNT, '').replace(LEADING_WHEN, '').trim();
  for (const { words } of HOBBIES) {
    const m = new RegExp(`(?:${words.source})$`, words.flags).exec(core);
    if (m) return m[0];
  }
  return core;
}

/** doneText는 안 한 일을 지운 원문 (deedTextOf) */
export function planNameDone(title: string, doneText: string): boolean {
  const letters = [...coreOf(title).replace(/[^\p{L}\p{N}]/gu, '')];
  if (letters.length < 2) return false;
  // 낱말 첫머리에서만 — "오늘은 행복한"에는 은행이 없다. 이름 안의 띄어쓰기는 보지 않는다 ("방 청소" ↔ "방청소했다")
  return new RegExp(`(?<![\\p{L}\\p{N}])${letters.join('\\s*')}${DONE_NEXT}`, 'iu').test(doneText);
}
