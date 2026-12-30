import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const processes = ['main', 'preload', 'renderer', 'core', 'parser', 'ai'];
const nodeOnly = ['electron', 'electron/*', 'node:*', '**/node-shared/**'];

/** Each process may import its own code and `shared`, never another process. */
const boundary = (name, extraPatterns = []) => ({
  files: [`src/${name}/**/*.{ts,tsx}`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: processes
              .filter((other) => other !== name)
              // Only relative paths. Packages such as echarts/core use the same names.
              .flatMap((other) => [`../**/${other}/**`, `../**/${other}`]),
            message: 'Processes communicate through typed messages, not imports. Use src/shared.',
          },
          ...extraPatterns,
        ],
      },
    ],
  },
});

const noNode = {
  group: nodeOnly,
  message: 'This code runs without Node or Electron access.',
};

export default defineConfig(
  globalIgnores([
    'out',
    'dist',
    'release',
    'coverage',
    'playwright-report',
    'test-results',
    // Temporary files that Vite writes while it loads a config file.
    '*.config.ts.*.mjs',
  ]),
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            'eslint.config.js',
            'scripts/*.js',
            'benchmarks/*.js',
            'tests/engine/app/*.js',
            'tests/e2e/*.cjs',
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['**/*.js'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  boundary('main'),
  boundary('preload'),
  boundary('core'),
  boundary('parser'),
  boundary('ai'),
  boundary('renderer', [noNode]),
  boundary('shared', [noNode]),
  prettier,
);
