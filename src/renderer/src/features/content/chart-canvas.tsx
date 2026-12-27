import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { init, use as registerParts } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ComponentProps } from '@shared/a2ui';
import { chartOptions, chartThemes } from './chart-options';

registerParts([
  BarChart,
  LineChart,
  PieChart,
  ScatterChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  CanvasRenderer,
]);

const darkTheme = '(prefers-color-scheme: dark)';

function watchTheme(onChange: () => void) {
  const query = matchMedia(darkTheme);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function ChartCanvas({ chart }: { chart: ComponentProps<'Chart'> }) {
  const container = useRef<HTMLDivElement>(null);
  const isDark = useSyncExternalStore(watchTheme, () => matchMedia(darkTheme).matches);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const instance = init(element);
    instance.setOption(chartOptions(chart, chartThemes[isDark ? 'dark' : 'light']));
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.dispose();
    };
  }, [chart, isDark]);

  return (
    <div
      ref={container}
      role="img"
      aria-label={`Chart: ${chart.title}. Choose Show data to read the values.`}
      className="h-72 rounded-lg border border-border bg-surface p-3"
    />
  );
}
