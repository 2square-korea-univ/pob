/**
 * 광장 사진의 메타데이터 지우기 — 그림 라이브러리 없이 JPEG 조각·PNG 덩어리를 걸러 다시 잇는다.
 * 지우는 것: EXIF(GPS·촬영 기기·시각·썸네일), XMP, IPTC, 주석, PNG 글 덩어리, 끝에 붙은 덧데이터.
 * 남기는 것: 그림을 그리는 데 필요한 조각과 색 정보(ICC·Adobe·sRGB). 픽셀은 다시 인코딩하지 않는다.
 * 앱이 올리기 전에 한 번 줄여 다시 저장하지만(EXIF가 이미 빠진다), 서버는 앱을 믿지 않고 여기서 다시 지운다.
 */

export type PhotoMime = 'image/jpeg' | 'image/png';

export interface CleanPhoto {
  bytes: Buffer;
  mime: PhotoMime;
  width: number;
  height: number;
}

const JPEG_SOI = 0xd8;
const JPEG_EOI = 0xd9;
const JPEG_SOS = 0xda;
const APP0 = 0xe0;
const APP2 = 0xe2;
const APP14 = 0xee;
const COM = 0xfe;

function isStandalone(marker: number) {
  return marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);
}

/** SOF0–SOF15 (DHT C4, JPG C8, DAC CC 빼고) — 그림 크기가 여기 있다 */
function isStartOfFrame(marker: number) {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/** APPn 중 남기는 것: JFIF(APP0), ICC 색 정보(APP2 "ICC_PROFILE"), Adobe 색 변환(APP14) */
function keepAppSegment(marker: number, payload: Buffer) {
  if (marker === APP0 || marker === APP14) return true;
  if (marker === APP2) return payload.subarray(0, 12).toString('latin1') === 'ICC_PROFILE\0';
  return false;
}

/** 엔트로피 데이터 다음 표지(FF 뒤 00·RSTn이 아닌 것)의 자리 */
function nextMarkerAfterScan(buf: Buffer, from: number): number {
  for (let i = from; i < buf.length - 1; i++) {
    if (buf[i] !== 0xff) continue;
    const next = buf[i + 1];
    if (next === 0x00 || next === 0xff || (next >= 0xd0 && next <= 0xd7)) continue;
    return i;
  }
  return -1;
}

function stripJpeg(buf: Buffer): CleanPhoto | null {
  const out: Buffer[] = [buf.subarray(0, 2)];
  let width = 0;
  let height = 0;
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) return null;
    while (buf[i] === 0xff && buf[i + 1] === 0xff) i++; // 채움 바이트
    const marker = buf[i + 1];
    if (marker === undefined) return null;
    if (marker === JPEG_EOI) {
      out.push(buf.subarray(i, i + 2)); // 끝 뒤에 붙은 덧데이터(다른 그림·메타)는 버린다
      return width > 0 && height > 0 ? { bytes: Buffer.concat(out), mime: 'image/jpeg', width, height } : null;
    }
    if (isStandalone(marker)) {
      out.push(buf.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > buf.length) return null;
    const length = buf.readUInt16BE(i + 2);
    const end = i + 2 + length;
    if (length < 2 || end > buf.length) return null;
    const payload = buf.subarray(i + 4, end);
    if (isStartOfFrame(marker) && payload.length >= 5) {
      height = payload.readUInt16BE(1);
      width = payload.readUInt16BE(3);
    }
    const isApp = marker >= APP0 && marker <= 0xef;
    if (marker !== COM && (!isApp || keepAppSegment(marker, payload))) out.push(buf.subarray(i, end));
    if (marker === JPEG_SOS) {
      const next = nextMarkerAfterScan(buf, end);
      if (next < 0) return null;
      out.push(buf.subarray(end, next));
      i = next;
    } else {
      i = end;
    }
  }
  return null;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** 남기는 보조 덩어리 — 투명도·색 정보·픽셀 비율. 글(tEXt·zTXt·iTXt)·eXIf·tIME 등은 버린다 */
const PNG_KEEP_ANCILLARY = new Set(['tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'pHYs', 'bKGD']);

function stripPng(buf: Buffer): CleanPhoto | null {
  const out: Buffer[] = [PNG_SIGNATURE];
  let width = 0;
  let height = 0;
  let i = PNG_SIGNATURE.length;
  while (i + 12 <= buf.length) {
    const length = buf.readUInt32BE(i);
    const type = buf.subarray(i + 4, i + 8).toString('latin1');
    const end = i + 12 + length;
    if (end > buf.length) return null;
    if (type === 'IHDR') {
      width = buf.readUInt32BE(i + 8);
      height = buf.readUInt32BE(i + 12);
    }
    const critical = type[0] === type[0].toUpperCase();
    if (critical || PNG_KEEP_ANCILLARY.has(type)) out.push(buf.subarray(i, end));
    if (type === 'IEND') {
      return width > 0 && height > 0 ? { bytes: Buffer.concat(out), mime: 'image/png', width, height } : null;
    }
    i = end;
  }
  return null;
}

/**
 * 올린 바이트의 종류를 머리 바이트로 정하고(앱이 말한 종류는 믿지 않는다) 메타데이터를 지운다.
 * JPEG·PNG가 아니거나 조각이 깨졌으면 null.
 */
export function stripImageMetadata(buf: Buffer): CleanPhoto | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === JPEG_SOI && buf[2] === 0xff) return stripJpeg(buf);
  if (buf.length > 8 && buf.subarray(0, 8).equals(PNG_SIGNATURE)) return stripPng(buf);
  return null;
}

export function photoExtension(mime: PhotoMime): string {
  return mime === 'image/png' ? 'png' : 'jpg';
}
