import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { buildSurface, type ContentBlock } from '@shared/a2ui';
import type { Source } from '@shared/domain/source';
import { NavigationProvider, useNavigation } from '../../app/navigation';
import { Surface } from './surface';

// jsdom cannot draw on a canvas. The options have their own test.
vi.mock('./chart-canvas', () => ({ ChartCanvas: () => <p>chart drawing</p> }));

afterEach(cleanup);
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));

const source: Source = {
  documentId: 7,
  documentName: 'Report.pdf',
  folderPath: 'Finance',
  versionNumber: 1,
  location: { kind: 'page', page: 4 },
  excerpt: 'Revenue grew by 12%.',
};

function CurrentRoute() {
  return <output>{JSON.stringify(useNavigation().route)}</output>;
}

function show(messages: unknown) {
  render(
    <NavigationProvider>
      <Surface messages={messages} />
      <CurrentRoute />
    </NavigationProvider>,
  );
}
const showBlocks = (...blocks: ContentBlock[]) => show(buildSurface('test', blocks));

const fallback = 'This content cannot be shown.';

test('an evidence card shows the exact text and opens the source', async () => {
  showBlocks({ component: 'EvidenceCard', source, number: 2, lowConfidence: true });
  expect(screen.getByText(source.excerpt).tagName).toBe('MARK');
  expect(screen.getByText(/recognition was unsure/)).toBeTruthy();

  await userEvent.click(screen.getByRole('button', { name: 'Report.pdf Page 4 in Finance' }));
  const route = JSON.parse(screen.getByRole('status').textContent ?? '') as unknown;
  expect(route).toEqual({
    area: 'document',
    documentId: 7,
    versionNumber: 1,
    target: { location: source.location, excerpt: source.excerpt },
  });
});

test('a citation names its source', () => {
  showBlocks({ component: 'Citation', number: 3, source });
  expect(screen.getByRole('button', { name: 'Source 3: Report.pdf, Page 4' }).textContent).toBe(
    '3',
  );
});

test('a data table shows typed values', () => {
  showBlocks({
    component: 'DataTable',
    title: 'Revenue',
    columns: [
      { name: 'Region', type: 'text' },
      { name: 'Region', type: 'number' },
      { name: 'Final', type: 'boolean' },
    ],
    rows: [
      ['North', 12.5, true],
      ['South', null, false],
    ],
    source,
  });
  const rows = within(screen.getByRole('table', { name: 'Revenue' })).getAllByRole('row');
  expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
    ['Region', 'Region', 'Final'],
    ['North', '12.5', 'Yes'],
    ['South', '', 'No'],
  ]);
});

test('a comparison shows what was not found', () => {
  showBlocks({
    component: 'Comparison',
    title: 'Contracts',
    subjects: ['A', 'B'],
    rows: [{ aspect: 'Notice', findings: [{ text: '30 days', source }, null] }],
  });
  expect(screen.getByText('30 days')).toBeTruthy();
  expect(screen.getByText('Not found')).toBeTruthy();
});

test('a statistic shows its value and unit', () => {
  showBlocks({ component: 'Statistic', label: 'Total', value: 42, unit: 'kg' });
  expect(screen.getByText('42').textContent).toBe('42 kg');
});

test('a chart also shows its values as a table', async () => {
  showBlocks({
    component: 'Chart',
    title: 'Sales',
    xLabel: 'Year',
    data: { kind: 'bar', labels: ['2025', '2026'], series: [{ name: 'Units', values: [3, null] }] },
  });
  expect(screen.getByText('chart drawing')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Show data' }));
  expect(screen.getByRole('table').textContent).toBe('SalesYearUnits202532026');
});

test('text from documents never becomes markup', () => {
  const excerpt = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  showBlocks({ component: 'EvidenceCard', source: { ...source, excerpt } });
  expect(screen.getByText(excerpt)).toBeTruthy();
  expect(document.querySelector('img, script')).toBeNull();
});

const surface = { createSurface: { surfaceId: 's', catalogId: 'documind:catalog/v1' } };
const update = (...components: unknown[]) => [
  { version: '1.0', ...surface },
  { version: '1.0', updateComponents: { surfaceId: 's', components } },
];

test.each([
  ['nothing', undefined],
  ['text', 'hello'],
  ['no messages', []],
  ['an empty surface', [{ version: '1.0', ...surface }]],
  ['another version', [{ version: '7.0', ...surface }]],
  [
    'another catalog',
    [{ version: '1.0', createSurface: { surfaceId: 's', catalogId: 'https://example.com' } }],
  ],
  ['an unknown component', update({ id: 'root', component: 'Video', url: 'https://example.com' })],
  ['a missing property', update({ id: 'root', component: 'Statistic', label: 'Total' })],
  [
    'an extra property',
    update({ id: 'root', component: 'Statistic', label: 'a', value: 1, onClick: 'alert(1)' }),
  ],
  [
    'a value read from elsewhere',
    update({ id: 'root', component: 'Statistic', label: { path: '/secret' }, value: 1 }),
  ],
  [
    'a function call',
    update({
      id: 'root',
      component: 'Statistic',
      label: { call: 'openUrl', args: { url: 'https://example.com' } },
      value: 1,
    }),
  ],
  [
    'a component that contains itself',
    update({ id: 'root', component: 'Stack', children: ['root'] }),
  ],
  [
    'an unknown component inside a known one',
    update(
      { id: 'root', component: 'Stack', children: ['a'] },
      { id: 'a', component: 'Image', url: 'https://example.com/pixel.png' },
    ),
  ],
])('shows a notice for %s', (_name, messages) => {
  show(messages);
  expect(screen.getByText(fallback)).toBeTruthy();
  expect(document.querySelector('img, video, iframe, a')).toBeNull();
});

test('building a surface rejects values that are not valid', () => {
  const block = { component: 'Statistic', label: 'Total', value: Number.NaN } as const;
  expect(() => buildSurface('test', [block])).toThrow();
  expect(() =>
    buildSurface('test', [
      {
        component: 'Chart',
        title: 'Uneven',
        data: { kind: 'line', labels: ['a', 'b'], series: [{ name: 's', values: [1] }] },
      },
    ]),
  ).toThrow('Every series needs one value for each label.');
});

test('the source of a removed document stays readable, but cannot be opened', () => {
  const removed = { ...source, documentId: null };
  showBlocks(
    { component: 'EvidenceCard', source: removed },
    { component: 'Citation', number: 1, source: removed },
  );
  expect(screen.getByText(source.excerpt)).toBeTruthy();
  expect(screen.getByText(/removed from the library/)).toBeTruthy();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.getByRole<HTMLButtonElement>('button').disabled).toBe(true);
});
