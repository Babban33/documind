import { expect, test, vi } from 'vitest';
import { isAllowedRequest } from '../../../src/main/security/policy';

vi.mock('electron', () => ({ app: {} }));

test('allows application content', () => {
  expect(isAllowedRequest('app://documind/index.html')).toBe(true);
  expect(isAllowedRequest('data:image/png;base64,AAAA')).toBe(true);
});

test.for([
  'https://example.com/',
  'http://localhost:5173/',
  'ws://127.0.0.1/',
  'ftp://example.com/',
  'file:///C:/Users/',
])('blocks %s', (url) => {
  expect(isAllowedRequest(url)).toBe(false);
});

test('allows only the development server during development', () => {
  const devServer = 'http://localhost:5173';
  expect(isAllowedRequest('ws://localhost:5173/', devServer)).toBe(true);
  expect(isAllowedRequest('http://localhost:5174/', devServer)).toBe(false);
  expect(isAllowedRequest('https://example.com/', devServer)).toBe(false);
});
