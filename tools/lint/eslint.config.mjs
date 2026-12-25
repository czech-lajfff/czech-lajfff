import { fileURLToPath } from 'node:url';
import tseslint from 'typescript-eslint';

const unused = {
  args: 'after-used',
  argsIgnorePattern: '^_',
  caughtErrorsIgnorePattern: '^_',
  destructuredArrayIgnorePattern: '^_',
  varsIgnorePattern: '^_',
  ignoreRestSiblings: true,
};

export default [{
  files: ['{src,tests,tools}/**/*.{js,mjs,cjs,ts,tsx,mts,cts}'],
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: {
      // The JS project includes implementations even when a sibling .d.mts exists.
      project: ['./tsconfig.json', './tsconfig.lint.json'],
      tsconfigRootDir: fileURLToPath(new URL('../..', import.meta.url)),
    },
  },
  plugins: { '@typescript-eslint': tseslint.plugin },
  linterOptions: { reportUnusedDisableDirectives: 'error' },
  rules: {
    '@typescript-eslint/no-unused-vars': ['error', unused],
    '@typescript-eslint/no-floating-promises': 'error',
  },
}, {
  // Published world data pins the bytes of this converter. Two clipping callbacks use only X.
  files: ['tools/build-world.mjs'],
  rules: { '@typescript-eslint/no-unused-vars': ['error', { ...unused, argsIgnorePattern: '^(?:_|z$)' }] },
}, {
  // Published IPR files pin this input. The second field of the junction pair is unused.
  files: ['tools/ipr-3d/panel-junction.mjs'],
  rules: { '@typescript-eslint/no-unused-vars': ['error', { ...unused, destructuredArrayIgnorePattern: '^(?:_|v$)' }] },
}];
