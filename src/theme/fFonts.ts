import { IBMPlexSansKR_400Regular } from '@expo-google-fonts/ibm-plex-sans-kr/400Regular';
import { IBMPlexSansKR_700Bold } from '@expo-google-fonts/ibm-plex-sans-kr/700Bold';
import { useFonts } from 'expo-font';

import { fFonts } from './f';

/**
 * 시안 F 글꼴 (모두 SIL OFL 1.1 — assets/fonts/*-OFL.txt).
 * - IBM Plex Sans KR 400/700: 화면 글자
 * - ArchivoF-Bold: Archivo를 폭 112%·굵기 700으로 고정하고 라틴 숫자만 남긴 것 (시안 .fig)
 * - Galmuri11-Bold: 윤슬의 말풍선·모습 태그·z
 * - Galmuri11-Regular: 지난 모습 이름표·결과 화면 모습 칩 (Bold와 같은 글자 범위로 줄인 것)
 * 반환값 [loaded, error] — 실패해도 시스템 글꼴로 화면은 뜬다.
 */
export function useFFonts() {
  return useFonts({
    [fFonts.body]: IBMPlexSansKR_400Regular,
    [fFonts.bold]: IBMPlexSansKR_700Bold,
    [fFonts.figure]: require('../../assets/fonts/ArchivoF-Bold.ttf'),
    [fFonts.pixel]: require('../../assets/fonts/Galmuri11-Bold.ttf'),
    [fFonts.pixelRegular]: require('../../assets/fonts/Galmuri11-Regular.ttf'),
  });
}
