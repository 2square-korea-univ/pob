/** 받침이 있으면 withJong, 없으면 withoutJong을 붙인다 (한글이 아니면 받침 없음으로 본다) */
export function josa(word: string, withJong: string, withoutJong: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const jong = code >= 0 && code <= 11171 ? code % 28 : 0;
  return word + (jong !== 0 ? withJong : withoutJong);
}
