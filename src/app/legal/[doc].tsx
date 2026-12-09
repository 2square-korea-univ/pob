import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';

import { isLegalDocId } from '@/components/legal/legalDocs';
import { LegalDocView } from '@/components/legal/LegalDocView';

/** 개인정보 처리방침(/legal/privacy)·이용약관(/legal/terms). 캐릭터 화면 맨 아래에서 연다 */
export default function LegalScreen() {
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const router = useRouter();
  if (!isLegalDocId(doc)) return <Redirect href="/character" />;
  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/character');
  };
  return <LegalDocView doc={doc} onClose={close} closeLabel="닫기" />;
}
