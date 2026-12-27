import { expect, test } from 'vitest';
import type { ChartData } from '@shared/domain/chart';
import { chartOptions, chartThemes } from './chart-options';

const options = (data: ChartData, labels = {}) =>
  chartOptions({ title: 'Test', data, ...labels }, chartThemes.light) as Record<string, never>;

test('bars keep every value, including gaps', () => {
  const result = options(
    { kind: 'bar', labels: ['a', 'b'], series: [{ name: 'Units', values: [-2, null] }] },
    { xLabel: 'Year' },
  );
  expect(result).toMatchObject({
    xAxis: { type: 'category', data: ['a', 'b'], name: 'Year' },
    series: [{ type: 'bar', name: 'Units', data: [{ value: -2 }, { value: null }] }],
  });
  expect(result).not.toHaveProperty('legend');
});

test('two or more series have a legend', () => {
  const series = ['a', 'b'].map((name) => ({ name, values: [1] }));
  expect(options({ kind: 'area', labels: ['x'], series })).toMatchObject({
    legend: { type: 'scroll' },
    series: [{ type: 'line', areaStyle: {} }, { type: 'line' }],
  });
});

test('pie, scatter and histogram charts use their own data', () => {
  const slices = [{ name: 'a', value: 1 }];
  expect(options({ kind: 'pie', slices })).toMatchObject({
    series: [{ type: 'pie', data: slices }],
  });
  expect(options({ kind: 'scatter', series: [{ name: 's', points: [[1, 2]] }] })).toMatchObject({
    xAxis: { type: 'value' },
    series: [{ type: 'scatter', data: [[1, 2]] }],
  });
  expect(options({ kind: 'histogram', bins: [{ from: 0, to: 10, count: 3 }] })).toMatchObject({
    xAxis: { data: ['0 to 10'] },
    series: [{ type: 'bar', data: [3] }],
  });
});

test('tooltips never build HTML', () => {
  expect(options({ kind: 'pie', slices: [{ name: '<b>', value: 1 }] })).toMatchObject({
    tooltip: { renderMode: 'richText' },
  });
});
