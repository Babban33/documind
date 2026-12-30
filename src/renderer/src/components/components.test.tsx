import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { RequestError } from '../lib/api';
import { ErrorState, ProgressBar } from './states';
import { Table } from './table';
import { Tabs } from './tabs';
import { Tree } from './tree';

afterEach(cleanup);

const nodes = [
  {
    id: 'reports',
    label: 'Reports',
    children: [
      { id: '2025', label: '2025' },
      { id: '2026', label: '2026' },
    ],
  },
  { id: 'letters', label: 'Letters' },
];

test('the tree supports the keyboard', async () => {
  const onSelect = vi.fn();
  render(<Tree label="Folders" nodes={nodes} selectedId={undefined} onSelect={onSelect} />);
  const user = userEvent.setup();
  const focused = () => document.activeElement?.textContent;

  await user.tab();
  expect(focused()).toBe('Reports');
  await user.keyboard('{ArrowDown}');
  expect(focused()).toBe('2025');
  await user.keyboard('{Enter}');
  expect(onSelect).toHaveBeenCalledWith('2025');

  await user.keyboard('{ArrowLeft}');
  expect(focused()).toBe('Reports');
  await user.keyboard('{ArrowLeft}');
  expect(screen.queryByText('2025')).toBeNull();
  await user.keyboard('{ArrowDown}');
  expect(focused()).toBe('Letters');
  await user.keyboard('{Home}{ArrowRight}');
  expect(screen.getByText('2025')).toBeTruthy();
});

test('tabs show one panel at a time', async () => {
  render(
    <Tabs
      label="Sections"
      tabs={[
        { id: 'a', label: 'First', content: 'First content' },
        { id: 'b', label: 'Second', content: 'Second content' },
      ]}
    />,
  );
  expect(screen.getByText('First content')).toBeTruthy();
  await userEvent.click(screen.getByRole('tab', { name: 'Second' }));
  expect(screen.queryByText('First content')).toBeNull();
  expect(screen.getByText('Second content')).toBeTruthy();
});

test('tables have a caption and column headers', () => {
  render(
    <Table
      caption="Revenue by year"
      rows={[{ year: 2025, value: '4.0' }]}
      rowKey={({ year }) => year}
      columns={[
        { header: 'Year', cell: ({ year }) => year },
        { header: 'Revenue', cell: ({ value }) => value, align: 'right' },
      ]}
    />,
  );
  expect(screen.getByRole('table', { name: 'Revenue by year' })).toBeTruthy();
  expect(screen.getAllByRole('columnheader')).toHaveLength(2);
});

test('errors say what to do next', async () => {
  const onRetry = vi.fn();
  const error = new RequestError({ code: 'UNAVAILABLE', message: 'It stopped.', action: 'Wait.' });
  render(<ErrorState error={error} onRetry={onRetry} />);
  expect(screen.getByRole('alert').textContent).toContain('It stopped.Wait.');
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(onRetry).toHaveBeenCalledOnce();
});

test('progress stays between 0 and 100 percent', () => {
  render(<ProgressBar value={1.4} label="Reading" />);
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100');
});
