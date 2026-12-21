import tseslint from 'typescript-eslint'

export default [
  {ignores: ['**/dist/**', 'build/**', '**/test-results/**', '**/playwright-report/**']},
  ...tseslint.configs.recommended,
  {rules: {'@typescript-eslint/no-non-null-assertion': 'off'}}
]
