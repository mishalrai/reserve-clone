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
  {
    // One control library: native form controls may only be written inside src/components/ui.
    // Everywhere else use TextField, Select, DatePicker, Checkbox, FileUpload and the rest of
    // '@/components/ui/controls' (see src/components/ui/README.md).
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/components/ui/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXOpeningElement[name.name=/^(input|select|textarea|option|optgroup|datalist)$/]",
          message: 'Native form controls are only allowed inside src/components/ui. Use the shared controls from @/components/ui/controls instead.',
        },
        {
          selector: "JSXAttribute[name.name='role'][value.value=/^(checkbox|radio|radiogroup|switch|combobox|listbox|option|textbox|searchbox|spinbutton|slider)$/]",
          message: 'Hand-rolled form controls are only allowed inside src/components/ui. Use the shared controls from @/components/ui/controls instead.',
        },
        {
          selector: "JSXAttribute[name.name='contentEditable']",
          message: 'Editable regions are form controls: build them in src/components/ui.',
        },
      ],
    },
  },
  globalIgnores(['.next/**', '.next-*/**', 'next-env.d.ts', 'node_modules/**']),
]);
