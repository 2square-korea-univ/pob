/**
 * 고르는 알약의 웹 키보드. react-native-web은 role이 button일 때만 스페이스를 누름으로 보고, 라디오 묶음의 화살표는
 * 모른다 — 화면 읽기에 라디오·체크로 알린 만큼 키보드도 그렇게 움직여야 한다.
 * RN에 기대지 않는 모듈이라 서버 검사(server/tests/plazaForm.test.ts)가 바로 부른다.
 */

/** 묶음 안에서 이 키를 눌렀을 때 고를 자리. 묶음이 다루지 않는 키면 null (엔터는 누름이 이미 처리한다) */
export function radioAfterKey(key: string, at: number, count: number): number | null {
  if (at < 0) return null;
  switch (key) {
    case ' ':
      return at;
    case 'ArrowDown':
    case 'ArrowRight':
      return (at + 1) % count;
    case 'ArrowUp':
    case 'ArrowLeft':
      return (at - 1 + count) % count;
    default:
      return null;
  }
}
