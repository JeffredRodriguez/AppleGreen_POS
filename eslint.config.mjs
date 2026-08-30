import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/out/**', '**/node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Los scripts de build corren en Node, no en el renderer.
    files: ['scripts/**/*.mjs', '*.config.mjs', '*.cjs'],
    languageOptions: {
      globals: { console: 'readonly', process: 'readonly', module: 'writable', require: 'readonly' }
    }
  },
  {
    rules: {
      // README 11: sin any, y sin @ts-ignore sin comentario que lo justifique.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-ignore': 'allow-with-description', 'ts-expect-error': 'allow-with-description' }
      ]
    }
  }
);
