import { join, resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { resolveAppFile } from '../../../src/main/security/app-protocol';

vi.mock('electron', () => ({ protocol: {} }));

const root = resolve('/application/renderer');

test('finds files inside the application', () => {
  expect(resolveAppFile(root, 'app://documind/index.html')).toBe(join(root, 'index.html'));
  expect(resolveAppFile(root, 'app://documind/assets/a%20b.js')).toBe(join(root, 'assets/a b.js'));
});

test.for([
  ['another host', 'app://elsewhere/index.html'],
  ['a parent folder', 'app://documind/..%2f..%2fsecret.html'],
  ['a Windows parent folder', 'app://documind/..%5c..%5csecret.html'],
  ['a sibling folder with the same prefix', 'app://documind/..%2frenderer-other%2findex.html'],
  ['a null character', 'app://documind/index.html%00.js'],
  ['invalid encoding', 'app://documind/%E0%A4%A.html'],
  ['an unexpected file type', 'app://documind/settings.json'],
  ['the root folder', 'app://documind/'],
] as const)('rejects %s', ([, url]) => {
  expect(resolveAppFile(root, url)).toBeUndefined();
});
