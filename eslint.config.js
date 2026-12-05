import tseslint from 'typescript-eslint';

const pureRestrictions = {
  'no-restricted-imports': [
    'error',
    { patterns: ['three', 'three/*', 'preact', 'preact/*', '@preact/*', '../ui/*', '../../ui/*'] },
  ],
  'no-restricted-properties': [
    'error',
    { object: 'Math', property: 'random', message: 'Use an Rng stream (src/core/rng.ts).' },
    { object: 'Date', property: 'now', message: 'Logic must not read wall-clock time.' },
    { object: 'performance', property: 'now', message: 'Logic must not read wall-clock time.' },
  ],
};

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'assets-src/**', 'public/**', 'src/assets/manifest.gen.ts', 'coverage/**'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['src/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use rng.cosmetic for visual randomness.' },
      ],
    },
  },
  { files: ['src/board/**', 'src/players/ai/**', 'src/minigames/**/logic.ts'], rules: pureRestrictions },
);
