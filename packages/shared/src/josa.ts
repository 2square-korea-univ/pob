/** 0~9를 읽은 소리의 받침 (영·일·이·삼·사·오·육·칠·팔·구) */
const DIGIT_JONG = 'ㅇㄹ ㅁ  ㄱㄹㄹ ';

/** 끝소리의 받침 — 닉네임이나 계획 이름은 숫자, 영문, 단위로 끝나기도 한다. 영문은 l·m·n·ng 소리만 받침으로 읽는다 */
function endingJong(word: string): 'none' | 'rieul' | 'other' {
  const written = word.replace(/[._]+$/, '');
  const read = written.toLowerCase();
  const last = read.slice(-1);
  const code = last.charCodeAt(0) - 0xac00;
  if (code >= 0 && code <= 11171) return code % 28 === 0 ? 'none' : code % 28 === 8 ? 'rieul' : 'other';
  if (/\d/.test(last)) {
    const jong = DIGIT_JONG[Number(last)];
    return jong === ' ' ? 'none' : jong === 'ㄹ' ? 'rieul' : 'other';
  }
  if (/\d\s*(?:[kcm]?m|[md]?l|k?cal)$/.test(read)) return 'none'; // 5km, 2L, 300kcal — 미터, 리터, 칼로리
  if (/\d\s*(?:g|[km]g|[KM]G)$/.test(written)) return 'other'; // 60kg — 킬로그램. 5G는 "오지"
  if (last === 'l') return 'rieul';
  return /(?:m|n|ng)$/.test(read) ? 'other' : 'none';
}

/** 받침이 있으면 withJong, 없으면 withoutJong을 붙인다 */
export function josa(word: string, withJong: string, withoutJong: string): string {
  return word + (endingJong(word) === 'none' ? withoutJong : withJong);
}

/** "별빛으로", "달로" — 으로/로는 ㄹ 받침도 받침이 없는 것처럼 붙는다 */
export function toward(word: string): string {
  return word + (endingJong(word) === 'other' ? '으로' : '로');
}
