const { withAndroidManifest } = require('expo/config-plugins');

const CAMERA = ['android.hardware.camera', 'android.hardware.camera.autofocus'];

module.exports = function withAndroidCamera(config) {
  return withAndroidManifest(config, (mod) => {
    const { manifest } = mod.modResults;

    // Android 9 이하에서 카메라를 열 때만 expo-image-picker가 저장소 쓰기 권한을 같이 묻는다. 그보다 새 기기에는 권한을 두지 않는다.
    const storage = (manifest['uses-permission'] ?? []).find(
      (p) => p.$['android:name'] === 'android.permission.WRITE_EXTERNAL_STORAGE',
    );
    if (storage) {
      storage.$['android:maxSdkVersion'] = '28';
      storage.$['tools:replace'] = 'android:maxSdkVersion';
    }

    // 카메라 권한이 있으면 Play는 카메라와 자동 초점을 필수로 보고, 없는 기기에 앱을 보여 주지 않는다. 셀카는 건너뛸 수 있으니 필수가 아니라고 적는다.
    manifest['uses-feature'] = [
      ...(manifest['uses-feature'] ?? []).filter((f) => !CAMERA.includes(f.$['android:name'])),
      ...CAMERA.map((name) => ({ $: { 'android:name': name, 'android:required': 'false' } })),
    ];
    return mod;
  });
};
