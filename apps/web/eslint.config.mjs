import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Vehicle photos come from the API's file endpoint through the same-origin proxy; they are
      // already sized for the web, so the image optimiser (and its sharp build) is not used.
      '@next/next/no-img-element': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': 'error',
      'react/no-danger': 'error',
    },
  },
  globalIgnores(['.next/**', '.next-*/**', 'next-env.d.ts', 'node_modules/**']),
]);
