import { Redirect } from 'expo-router';
import React from 'react';

/** 없는 주소(낡은 링크, 잘못 옮긴 주소)는 오늘 탭으로. 두지 않으면 expo-router의 영어 화면이 나온다 */
export default function NotFound() {
  return <Redirect href="/" />;
}
