import { expect, test } from 'vitest';
import { formatSize } from './format';

test('sizes use a unit that is easy to read', () => {
  expect(formatSize(0)).toBe('0 bytes');
  expect(formatSize(999)).toBe('999 bytes');
  expect(formatSize(2_400)).toBe('2 kB');
  expect(formatSize(3_260_000)).toBe('3.3 MB');
  expect(formatSize(5_000_000_000_000)).toBe('5,000 GB');
});
