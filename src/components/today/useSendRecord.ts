import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';

import { ApiError } from '@/api/client';
import { useAiConsent, useConsentQuestion } from '@/state/AiConsent';
import { useAppState } from '@/state/AppState';
import { useTutorial } from '@/state/Tutorial';

/**
 * 한 줄 보내기 → 기록 결과 화면 (오늘 탭 입력 줄, 첫 하루 "조금 전까지 뭐 하다 왔어?").
 * 튜토리얼 첫 기록이면 전리품이 꼭 하나 떨어진다 (서버에 닿지 못해 이 기기에서 만들 때도).
 * 외부 AI로 보내도 되는지 아직 답하지 않았으면 먼저 묻는다. 답하지 않고 닫으면 false — 보내지 않고, 쓰던 글은 입력 줄에 남는다.
 */
export function useSendRecord(): { busy: boolean; send: (line: string) => Promise<boolean> } {
  const router = useRouter();
  const { generateAdventure, refreshCharacter, showToast } = useAppState();
  const tutorial = useTutorial();
  const { askBefore } = useAiConsent();
  const asking = useConsentQuestion().question !== null;
  const [busy, setBusy] = useState(false);
  const firstRecord = !tutorial.state.steps.record;
  const completeTutorial = tutorial.complete;

  const send = useCallback(
    async (line: string): Promise<boolean> => {
      if (busy) return false;
      setBusy(true);
      try {
        const answer = await askBefore('record');
        if (answer === 'cancel') return false;
        const result = await generateAdventure(line, [], 0, { firstRecord, stayHome: answer === 'home' });
        completeTutorial('record');
        router.push(`/adventure/${result.id}`);
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.code === 'rate_limited') {
          showToast(error.message); // 서버가 다정한 안내 문구를 내려준다
        } else if (error instanceof ApiError && error.code === 'guardian_required') {
          // 다른 기기에서 만 14세 미만을 골랐다 — 프로필을 다시 받으면 앱 맨 바깥이 멈춤 화면으로 바꾼다 (_layout.tsx AgeWatch)
          await refreshCharacter();
        } else {
          showToast('한 줄을 보내지 못했어요. 잠시 뒤에 다시 보내 주세요');
        }
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, askBefore, firstRecord, generateAdventure, completeTutorial, router, refreshCharacter, showToast],
  );
  // 묻는 동안은 아직 보내는 중이 아니다
  return { busy: busy && !asking, send };
}
