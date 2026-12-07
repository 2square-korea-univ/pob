/**
 * 광장 글 사진 고르기 — 사진 보관함에서 고르고, 긴 변 1600px로 줄여 JPEG로 다시 저장한다.
 * 다시 저장하면 EXIF(GPS·기기·시각)가 빠지고, 서버도 올라온 바이트에서 메타데이터를 한 번 더 지운다.
 * 카메라는 쓰지 않는다(보관함만). 위치 권한도 묻지 않는다.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

const LONG_SIDE = 1600;
const QUALITY = 0.8;

export interface LocalPhoto {
  key: string;
  uri: string;
  base64: string;
  width: number;
  height: number;
}

async function shrink(asset: ImagePicker.ImagePickerAsset, i: number): Promise<LocalPhoto> {
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > LONG_SIDE) {
    context.resize(asset.width >= asset.height ? { width: LONG_SIDE } : { height: LONG_SIDE });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY, base64: true });
  if (!saved.base64) throw new Error('사진을 읽지 못했어요.');
  return { key: `${Date.now()}-${i}`, uri: saved.uri, base64: saved.base64, width: saved.width, height: saved.height };
}

/**
 * limit장까지. 고르지 않고 닫으면 빈 목록.
 * 큰 사진(HEIC 4032px 등)은 줄이는 데 몇 초 걸리므로, 고른 장 수를 onPicked로 먼저 알려 화면이 "준비 중"을 보이게 한다.
 */
export async function pickPhotos(limit: number, onPicked?: (count: number) => void): Promise<LocalPhoto[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    quality: 1,
    exif: false,
  });
  if (result.canceled) return [];
  const assets = result.assets.slice(0, limit);
  onPicked?.(assets.length);
  return Promise.all(assets.map(shrink));
}
