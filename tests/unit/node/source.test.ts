import { expect, test } from 'vitest';
import type { SourceLocation } from '../../../src/shared/domain/location';
import { describeLocation } from '../../../src/shared/domain/source';

test.each<[SourceLocation, string]>([
  [{ kind: 'page', page: 4 }, 'Page 4'],
  [
    { kind: 'section', headings: ['Terms', 'Notice'], paragraph: 12 },
    'Terms, Notice, paragraph 12',
  ],
  [{ kind: 'section', headings: [], paragraph: 1 }, 'paragraph 1'],
  [{ kind: 'cells', sheet: 'Revenue', range: 'A2:D20' }, 'Sheet Revenue, cells A2:D20'],
  [{ kind: 'cells', sheet: null, range: 'A2:D20' }, 'Cells A2:D20'],
  [{ kind: 'lines', start: 3, end: 9, headings: [] }, 'Lines 3 to 9'],
  [{ kind: 'lines', start: 3, end: 3, headings: ['Setup'] }, 'Setup, line 3'],
  [{ kind: 'image' }, 'Image'],
])('describes %o', (location, expected) => {
  expect(describeLocation(location)).toBe(expected);
});
