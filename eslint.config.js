// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    // 글자 배율 상한(1.35, src/theme/fontScale.ts) — 모든 글은 ScaledText의 Text·TextInput으로 그린다
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/common/ScaledText.tsx"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{
          name: "react-native",
          importNames: ["Text", "TextInput"],
          message: "글자 배율 상한을 지키도록 '@/components/common/ScaledText'의 Text·TextInput을 쓰세요.",
        }],
      }],
    },
  },
]);
