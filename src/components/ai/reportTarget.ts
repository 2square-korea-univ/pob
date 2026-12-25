/**
 * 알릴 수 있는 AI 결과인지 (docs/PRIVACY_AND_SAFETY.md 10절). null이면 "이상한 결과 알리기"를 보이지 않는다.
 * RN에 기대지 않는 모듈이라 시험(server/tests/aiReportApp.test.ts)이 바로 부른다.
 */
import type { AdventureResult, AiReportKind, AvatarView } from '../../../packages/shared/src';

/** 알릴 결과 하나. title은 어느 이야기인지 화면에 보일 제목(보내지 않는다), avatar의 key는 그림 폴더 열쇠다 (AvatarView.current의 key나 coatKey) */
export type AiReportTarget = { kind: 'story'; adventureId: string; title: string } | { kind: 'avatar'; key: string };

export const REPORT_COPY = {
  link: '이상한 결과 알리기',
  send: '알리기',
  sending: '보내는 중',
  sent: '알렸어요',
  failed: '알리지 못했어요. 잠시 뒤에 다시 눌러 주세요.',
} as const;

/** 운영자에게 가는 것 */
export const REPORT_SENDS: Readonly<Record<AiReportKind, string>> = {
  story: '이야기와 고른 이유만 운영자에게 보내요. 내가 쓴 글은 빼고요.',
  avatar: '그려진 그림과 고른 이유만 운영자에게 보내요.',
};

/** 서버가 만든 기록 id는 uuid다. 이 기기에서 만든 결과(adv-<기록 id>)와 오프라인 데모 기록은 서버에 없다 */
const SERVER_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** 이야기: 서버에 있고, 다 채워졌고, 예시 기록이 아닌 것 */
export function storyReportTarget(
  adventure: Pick<AdventureResult, 'id' | 'title' | 'pending'> | undefined,
  example: boolean,
): AiReportTarget | null {
  if (!adventure || example || adventure.pending?.includes('story') || !SERVER_ID.test(adventure.id)) return null;
  return { kind: 'story', adventureId: adventure.id, title: adventure.title };
}

/**
 * 내 캐릭터: 셀카로 그린 것만 — 머리·옷 색 고르기와 윤슬은 AI가 그린 그림이 아니다.
 * 코트 차림은 따로 그린 그림이라, 코트를 입고 있으면 지금 보이는 그쪽을 알린다
 */
export function avatarReportTarget(current: AvatarView['current'], coatOn: boolean): AiReportTarget | null {
  if (current?.source !== 'selfie') return null;
  return { kind: 'avatar', key: (coatOn && current.coatKey) || current.key };
}

/** 같은 결과인지 가리는 이름 */
export const reportTargetId = (target: AiReportTarget): string =>
  target.kind === 'story' ? target.adventureId : target.key;
