import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/out/**', '**/node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Scripts de build y arnes del spike: corren en Node, no en el renderer.
    files: ['scripts/**/*.mjs', 'spike/**/*.mjs', '*.config.mjs', '*.cjs'],
    languageOptions: { globals: { ...globals.node } }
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
