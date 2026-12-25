const { withAndroidManifest } = require('expo/config-plugins');

// Android 9 이하에서 카메라를 열 때만 expo-image-picker가 저장소 쓰기 권한을 같이 묻는다. 그보다 새 기기에는 권한을 두지 않는다.
module.exports = function withLegacyCameraStorage(config) {
  return withAndroidManifest(config, (mod) => {
    const permissions = mod.modResults.manifest['uses-permission'] ?? [];
    const storage = permissions.find((p) => p.$['android:name'] === 'android.permission.WRITE_EXTERNAL_STORAGE');
    if (storage) {
      storage.$['android:maxSdkVersion'] = '28';
      storage.$['tools:replace'] = 'android:maxSdkVersion';
    }
    return mod;
  });
};
