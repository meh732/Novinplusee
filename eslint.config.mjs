import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'dist-server/**/*',
      'release/**/*',
      'src-tauri/**/*',
      'windows_setup/**/*',
      'node_modules/**/*',
    ],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
