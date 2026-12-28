import ts from 'typescript-eslint'
import vue from 'eslint-plugin-vue'

export default [
  ...ts.configs.recommended,
  ...vue.configs['flat/essential'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: ts.parser, extraFileExtensions: ['.vue'] } },
  },
  { rules: { '@typescript-eslint/no-explicit-any': 'error', 'vue/multi-word-component-names': 'off' } },
  {
    files: ['packages/game-core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: ['vue', 'pinia', 'three', '@tauri-apps/*', '@poke-life/game-renderer'] },
      ],
    },
  },
]
