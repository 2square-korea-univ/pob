/**
 * 셀카 한 장 — 앞 카메라로 찍고, 긴 변 768px JPEG로 줄여 다시 저장한다 (EXIF·GPS가 빠진다).
 * 서버도 받은 바이트에서 메타데이터를 한 번 더 지우고, 캐릭터를 그린 뒤 사진은 어디에도 남기지 않는다.
 * 웹은 파일 고르기(휴대폰은 카메라)로 열린다. 권한을 거절했거나, 찍지 않고 닫았거나, 이 기기에서 카메라를 못 열면 null.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

const LONG_SIDE = 768;
const QUALITY = 0.8;

export interface Selfie {
  /** 기기 안 미리보기 (그리는 동안 흐리게 보여 준다) */
  uri: string;
  base64: string;
}

export async function takeSelfie(): Promise<Selfie | null> {
  try {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return null;
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      cameraType: ImagePicker.CameraType.front,
      quality: 1,
      exif: false,
    });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return null;
    const context = ImageManipulator.manipulate(asset.uri);
    if (Math.max(asset.width, asset.height) > LONG_SIDE) {
      context.resize(asset.width >= asset.height ? { width: LONG_SIDE } : { height: LONG_SIDE });
    }
    const image = await context.renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY, base64: true });
    return saved.base64 ? { uri: saved.uri, base64: saved.base64 } : null;
  } catch {
    return null;
  }
}
