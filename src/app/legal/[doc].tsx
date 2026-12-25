import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';

import { AccountDeleteLink } from '@/components/legal/AccountDelete';
import { LegalDocView } from '@/components/legal/LegalDocView';
import { isLegalPageId } from '@/components/legal/legalNext';

/**
 * 개인정보 처리방침(/legal/privacy)·이용약관(/legal/terms). 캐릭터 화면 맨 아래에서 연다.
 * 바뀌는 내용(/legal/changes)과 바뀔 전문(/legal/privacy-next·terms-next)은 오늘 탭 안내와 두 문서 맨 위에서 연다
 */
export default function LegalScreen() {
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const router = useRouter();
  if (!isLegalPageId(doc)) return <Redirect href="/character" />;
  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/character');
  };
  return (
    <LegalDocView page={doc} onOpen={(page) => router.push(`/legal/${page}`)} onClose={close} closeLabel="닫기">
      {doc === 'changes' ? <AccountDeleteLink /> : null}
    </LegalDocView>
  );
}
