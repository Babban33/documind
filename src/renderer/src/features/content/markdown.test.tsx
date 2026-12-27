import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Citation } from '@shared/domain/answer';
import { NavigationProvider } from '../../app/navigation';
import { Markdown } from './markdown';

afterEach(cleanup);

const citation: Citation = {
  number: 1,
  documentId: 7,
  documentName: 'Report.pdf',
  folderPath: '',
  versionNumber: 1,
  location: { kind: 'page', page: 4 },
  excerpt: 'Revenue',
  lowConfidence: false,
  isOutdated: false,
};

function show(text: string): HTMLElement {
  const { container } = render(
    <NavigationProvider>
      <Markdown text={text} citations={[citation]} />
    </NavigationProvider>,
  );
  return container;
}

test('shows the structure of an answer', () => {
  const container = show(
    [
      '# Result',
      'Sales **grew** by _12%_ & `more`',
      '',
      '3. third',
      '4. fourth',
      '',
      '| A | B |',
      '| - | - |',
      '| 1 | **2** |',
    ].join('\n'),
  );
  expect(screen.getByRole('heading', { level: 3, name: 'Result' })).toBeTruthy();
  expect(container.querySelector('strong')?.textContent).toBe('grew');
  expect(container.querySelector('p')?.textContent).toBe('Sales grew by 12% & more');
  expect(screen.getByRole<HTMLOListElement>('list').start).toBe(3);
  expect(screen.getAllByRole('cell').map(({ textContent }) => textContent)).toEqual(['1', '2']);
});

test('shows citations and what was not confirmed', () => {
  const container = show(
    'Sales grew [[1]]. This is good. [[interpretation]] It was 99 [[unconfirmed]] [[1]] [[8]]',
  );
  expect(screen.getAllByRole('button', { name: 'Source 1: Report.pdf, Page 4' })).toHaveLength(2);
  expect(container.textContent).toBe(
    'Sales grew 1. This is good. (interpretation) It was 99 (not confirmed) 1 ',
  );
});

test.each([
  '<img src="https://example.com/a.png" onerror="alert(1)">',
  '<script>alert(1)</script>',
  '![picture](https://example.com/a.png)',
  '[click](https://example.com)',
  '[click](javascript:alert(1))',
  'https://example.com',
  '<https://example.com>',
  '<iframe src="https://example.com"></iframe>',
  '<style>body { display: none }</style>',
  '<svg onload=alert(1)>',
  '[a]: https://example.com\n\n[a]',
  '| <img src=x> |\n| - |\n| <video src=x> |',
  '- <a href="https://example.com">x</a>',
])('contains nothing active or remote: %s', (text) => {
  const container = show(text);
  const allowed = 'div,p,ul,ol,li,table,thead,tbody,tr,th,td';
  const others = [...container.querySelectorAll('*')].filter(
    (element) => !element.matches(allowed),
  );
  expect(others.map(({ outerHTML }) => outerHTML)).toEqual([]);
  const attributes = [...container.querySelectorAll('*')].flatMap((element) =>
    element.getAttributeNames(),
  );
  expect(attributes.filter((name) => !['class', 'scope', 'start'].includes(name))).toEqual([]);
});
