import type { EChartsCoreOption } from 'echarts/core';
import type { ComponentProps } from '@shared/a2ui';
import { formatAxisNumber, formatNumber } from '../../lib/format';
import { binLabel } from './chart-table';

export interface ChartTheme {
  /** Checked for contrast and colour vision differences. The order matters. */
  series: string[];
  surface: string;
  text: string;
  mutedText: string;
  line: string;
}

export const chartThemes: Record<'light' | 'dark', ChartTheme> = {
  light: {
    series: [
      '#257de0',
      '#f47230',
      '#00b894',
      '#f2a600',
      '#ee7fac',
      '#008a17',
      '#6a4ce2',
      '#ec4647',
    ],
    surface: '#ffffff',
    text: '#0f172a',
    mutedText: '#556378',
    line: '#e2e8f0',
  },
  dark: {
    series: [
      '#338ced',
      '#e76624',
      '#00a888',
      '#d28e05',
      '#e24d8b',
      '#0aac23',
      '#9887ef',
      '#eb6263',
    ],
    surface: '#1a202c',
    text: '#e8ecf3',
    mutedText: '#a3aec0',
    line: '#2f3848',
  },
};

type ChartProps = ComponentProps<'Chart'>;

function describeSeries(data: ChartProps['data'], theme: ChartTheme) {
  const gap = { borderColor: theme.surface, borderWidth: 1 };
  switch (data.kind) {
    case 'pie':
      return [
        {
          type: 'pie',
          radius: ['45%', '72%'],
          itemStyle: { borderColor: theme.surface, borderWidth: 2 },
          label: { color: theme.text, formatter: '{b}: {d}%' },
          labelLine: { lineStyle: { color: theme.mutedText } },
          data: data.slices,
        },
      ];
    case 'scatter':
      return data.series.map(({ name, points }) => ({
        type: 'scatter',
        name,
        symbolSize: 9,
        itemStyle: gap,
        data: points,
      }));
    case 'histogram':
      return [
        {
          type: 'bar',
          name: 'Count',
          barCategoryGap: 2,
          itemStyle: { borderRadius: [4, 4, 0, 0] },
          data: data.bins.map(({ count }) => count),
        },
      ];
    case 'bar':
      return data.series.map(({ name, values }) => ({
        type: 'bar',
        name,
        barMaxWidth: 24,
        barGap: '10%',
        // The rounded end is the end that carries the value.
        data: values.map((value) => ({
          value,
          itemStyle: { borderRadius: (value ?? 0) < 0 ? [0, 0, 4, 4] : [4, 4, 0, 0] },
        })),
      }));
    default:
      return data.series.map(({ name, values }) => ({
        type: 'line',
        name,
        symbol: 'circle',
        symbolSize: 9,
        showSymbol: values.length <= 24,
        itemStyle: gap,
        lineStyle: { width: 2 },
        ...(data.kind === 'area' ? { areaStyle: { opacity: 0.1 } } : {}),
        data: values,
      }));
  }
}

function categories(data: ChartProps['data']): string[] | undefined {
  if (data.kind === 'histogram') return data.bins.map(({ from, to }) => binLabel(from, to));
  return 'labels' in data ? data.labels : undefined;
}

export function chartOptions(chart: ChartProps, theme: ChartTheme): EChartsCoreOption {
  const { data, xLabel, yLabel } = chart;
  const labels = categories(data);
  const hasLegend = 'series' in data && data.series.length > 1;
  const text = { color: theme.mutedText, fontFamily: 'Inter Variable', fontSize: 12 };
  const axis = {
    nameLocation: 'middle',
    nameTextStyle: text,
    axisLabel: { ...text, hideOverlap: true },
    axisLine: { lineStyle: { color: theme.line } },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: theme.line } },
  };
  const valueAxis = {
    ...axis,
    type: 'value',
    axisLabel: { ...axis.axisLabel, formatter: formatAxisNumber },
  };

  return {
    animation: false,
    color: theme.series,
    textStyle: { fontFamily: 'Inter Variable', color: theme.text },
    tooltip: {
      // The usual tooltip builds HTML from names in the document. This one draws plain text.
      renderMode: 'richText',
      trigger: labels ? 'axis' : 'item',
      backgroundColor: theme.surface,
      borderColor: theme.line,
      textStyle: { color: theme.text, fontFamily: 'Inter Variable', fontSize: 13 },
      valueFormatter: (value: unknown) =>
        (Array.isArray(value) ? value : [value])
          .map((part) => (typeof part === 'number' ? formatNumber(part) : 'No value'))
          .join(', '),
    },
    ...(hasLegend
      ? { legend: { top: 0, left: 0, type: 'scroll', icon: 'circle', textStyle: text } }
      : {}),
    ...(data.kind === 'pie'
      ? {}
      : {
          grid: {
            top: hasLegend ? 40 : 16,
            right: 16,
            bottom: 8,
            left: 8,
            outerBoundsMode: 'same',
            outerBoundsContain: 'all',
          },
          xAxis: {
            ...(labels ? { ...axis, type: 'category', data: labels } : valueAxis),
            ...(xLabel ? { name: xLabel } : {}),
            ...(data.kind === 'scatter' ? { scale: true } : {}),
          },
          yAxis: {
            ...valueAxis,
            ...(yLabel ? { name: yLabel } : {}),
            ...(data.kind === 'scatter' ? { scale: true } : {}),
          },
        }),
    series: describeSeries(data, theme),
  };
}
