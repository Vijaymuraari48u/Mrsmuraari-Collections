// Code-quality checks for the API, the web app and the tests. Aimed at real bugs (hooks misuse, unused code,
// unsafe patterns), not formatting. Run: npm run lint
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import next from '@next/eslint-plugin-next';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', '**/.next*/**', '.cache/**', '.devdb/**', 'tests/e2e/.*/**', 'apps/api/storage/**', '**/*.d.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      // The codebase deliberately uses `any` at API/JSON boundaries; type-checking (tsc) is the strict gate.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
      '@typescript-eslint/no-require-imports': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Test scripts count results with `ok ? pass++ : fail++`.
      '@typescript-eslint/no-unused-expressions': ['error', { allowTernary: true, allowShortCircuit: true }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks, '@next/next': next },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...next.configs.recommended.rules,
      // Product and user images come from many hosts (old site, suppliers, uploads); next/image is not used on purpose.
      '@next/next/no-img-element': 'off',
      '@next/next/no-html-link-for-pages': ['error', 'apps/web/src/app'],
    },
  },
  {
    // NestJS uses classes with empty constructors and parameter properties for dependency injection.
    files: ['apps/api/**/*.ts'],
    rules: { '@typescript-eslint/no-useless-constructor': 'off', '@typescript-eslint/no-empty-function': 'off' },
  },
);
