import { useRouter } from 'expo-router';
import React from 'react';

import { DocLink } from '@/components/legal/LegalLinks';
import { useFirstReward } from '@/state/FirstReward';

/**
 * 캐릭터 화면 맨 아래 "다른 기기 기록 불러오기" → /continue. 이 계정에 로그인을 이었으면 보이지 않는다
 * (이미 되찾을 수 있는 계정이다). 켜진 로그인이 없어도 보이지 않는다
 */
export function ContinueLink() {
  const router = useRouter();
  const { signedIn, providers } = useFirstReward();
  if (signedIn || !providers?.length) return null;
  return <DocLink label="다른 기기 기록 불러오기" onPress={() => router.push('/continue')} />;
}
