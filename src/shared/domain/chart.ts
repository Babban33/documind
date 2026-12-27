import { z } from 'zod';

const value = z.number().finite();

/** More series cannot be told apart by colour. */
const maximumSeries = 8;
const maximumPointSeries = 3;

const series = z.object({ name: z.string(), values: z.array(value.nullable()) }).strict();

/** Values for one chart, already calculated from the user's documents. */
export const chartDataSchema = z
  .discriminatedUnion('kind', [
    z
      .object({
        kind: z.enum(['bar', 'line', 'area']),
        labels: z.array(z.string()).min(1),
        series: z.array(series).min(1).max(maximumSeries),
      })
      .strict(),
    z
      .object({
        kind: z.literal('pie'),
        slices: z
          .array(z.object({ name: z.string(), value: value.nonnegative() }).strict())
          .min(1)
          .max(maximumSeries),
      })
      .strict(),
    z
      .object({
        kind: z.literal('scatter'),
        series: z
          .array(
            z
              .object({ name: z.string(), points: z.array(z.tuple([value, value])).min(1) })
              .strict(),
          )
          .min(1)
          .max(maximumPointSeries),
      })
      .strict(),
    z
      .object({
        kind: z.literal('histogram'),
        bins: z
          .array(
            z.object({ from: value, to: value, count: z.number().int().nonnegative() }).strict(),
          )
          .min(1),
      })
      .strict(),
  ])
  .refine(
    (data) =>
      !('labels' in data) ||
      data.series.every(({ values }) => values.length === data.labels.length),
    { message: 'Every series needs one value for each label.' },
  );

export type ChartData = z.infer<typeof chartDataSchema>;
