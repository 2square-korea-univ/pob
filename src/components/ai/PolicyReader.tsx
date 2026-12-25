/**
 * 묻는 자리에서 바로 읽는 처리방침. 다른 화면으로 가지 않는다 — 시트(모달)는 다른 화면을 가리고, 웹에서 뒤로 가면
 * 묻던 것이 사라진다. 읽고 닫으면 묻던 그대로다.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { LegalDocView } from '@/components/legal/LegalDocView';
import type { LegalPageId } from '@/components/legal/legalNext';
import { AI_CONSENT_UI } from '@/state/aiConsentFlow';
import { fSpace } from '@/theme/f';

import { useTitleFocus } from './useTitleFocus';

export interface PolicyReading {
  /** 읽는 문서들 — 맨 끝이 지금 보이는 것. 비었으면 묻는 글이 보인다 */
  pages: readonly LegalPageId[];
  open: (page: LegalPageId) => void;
  /** 한 장만 닫는다 */
  back: () => void;
  reset: () => void;
}

/** 부르는 쪽이 지닌다 — 안드로이드 뒤로(시트의 onBack)가 시트보다 문서를 먼저 닫아야 해서 */
export function usePolicyReading(): PolicyReading {
  const [pages, setPages] = useState<readonly LegalPageId[]>([]);
  const open = useCallback((page: LegalPageId) => setPages((all) => [...all, page]), []);
  const back = useCallback(() => setPages((all) => all.slice(0, -1)), []);
  const reset = useCallback(() => setPages([]), []);
  return useMemo(() => ({ pages, open, back, reset }), [pages, open, back, reset]);
}

export function PolicyReader({ reading, fill }: { reading: PolicyReading; fill?: boolean }) {
  const page = reading.pages.at(-1);
  // 문서마다 새로 뜬다 — 맨 위에서 시작하고 제목으로 초점이 간다
  return page ? <PolicyPage key={reading.pages.length} page={page} reading={reading} fill={fill} /> : null;
}

function PolicyPage({ page, reading, fill }: { page: LegalPageId; reading: PolicyReading; fill?: boolean }) {
  const { bottom } = useSafeAreaInsets();
  const titleRef = useTitleFocus();
  return (
    // 문서는 제 바탕을 지녀서, 바깥(시트·첫 하루 화면)이 둔 좌우·아래 여백까지 채워야 한 장으로 보인다
    <View style={[styles.bleed, fill ? styles.fill : styles.sheet, { marginBottom: -Math.max(bottom, fSpace.md) }]}>
      <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, bottom, left: 0 }}>
        <LegalDocView page={page} onOpen={reading.open} onClose={reading.back} closeLabel={AI_CONSENT_UI.close} titleRef={titleRef} />
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  bleed: {
    marginHorizontal: -fSpace.md,
  },
  fill: {
    flex: 1,
  },
  // 시트는 안의 높이만큼만 커진다 — 넉넉히 잡고 시트의 최대 높이까지 줄어들게 한다
  sheet: {
    height: 2000,
    flexShrink: 1,
  },
});
