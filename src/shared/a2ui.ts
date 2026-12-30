import { z } from 'zod';
import { chartDataSchema } from './domain/chart';
import type { CalculatedChart } from './domain/chart-request';
import { columnTypes } from './domain/documents';
import { type Source, sourceSchema } from './domain/source';

/*
 * Answers and analysis reach the interface as A2UI messages (https://a2ui.org). Application code
 * builds every message from validated data. A model never writes one, so it cannot supply a chart
 * value or a citation detail.
 */

export const A2UI_VERSION = '1.0';
export const CATALOG_ID = 'documind:catalog/v1';

const cell = z.union([z.string(), z.number().finite(), z.boolean(), z.null()]);

/** The properties of every component that a message can use. */
export const componentSchemas = {
  Citation: z.object({ number: z.number().int().positive(), source: sourceSchema }).strict(),
  EvidenceCard: z
    .object({
      source: sourceSchema,
      number: z.number().int().positive().optional(),
      /** Set when text recognition was unsure about this passage. */
      lowConfidence: z.boolean().optional(),
      /** Set when the document has changed since. */
      isOutdated: z.boolean().optional(),
    })
    .strict(),
  DataTable: z
    .object({
      title: z.string(),
      columns: z.array(z.object({ name: z.string(), type: z.enum(columnTypes) }).strict()).min(1),
      rows: z.array(z.array(cell)),
      source: sourceSchema.optional(),
    })
    .strict(),
  Comparison: z
    .object({
      title: z.string(),
      subjects: z.array(z.string()).min(2),
      rows: z.array(
        z
          .object({
            aspect: z.string(),
            /** One finding for each subject. Null means that nothing was found. */
            findings: z.array(
              z.object({ text: z.string(), source: sourceSchema }).strict().nullable(),
            ),
          })
          .strict(),
      ),
    })
    .strict(),
  Statistic: z
    .object({
      label: z.string(),
      value: z.union([z.string(), z.number().finite()]),
      unit: z.string().optional(),
      source: sourceSchema.optional(),
    })
    .strict(),
  Chart: z
    .object({
      title: z.string(),
      xLabel: z.string().optional(),
      yLabel: z.string().optional(),
      data: chartDataSchema,
      source: sourceSchema.optional(),
    })
    .strict(),
};

export type ComponentName = keyof typeof componentSchemas;
export type ComponentProps<Name extends ComponentName> = z.infer<(typeof componentSchemas)[Name]>;
export type ContentBlock = {
  [Name in ComponentName]: { component: Name } & ComponentProps<Name>;
}[ComponentName];

/** Everything that a chart shows, without what is said about it in other places. */
export function chartBlock(
  { title, xLabel, yLabel, data }: Omit<CalculatedChart, 'rowCount' | 'notes'>,
  source?: Source,
): ContentBlock {
  return {
    component: 'Chart',
    title,
    data,
    ...(xLabel === undefined ? {} : { xLabel }),
    ...(yLabel === undefined ? {} : { yLabel }),
    ...(source ? { source } : {}),
  };
}

/** Builds the messages that show the blocks in order. Throws if a block is not valid. */
export function buildSurface(surfaceId: string, blocks: ContentBlock[]) {
  const children = blocks.map(({ component, ...properties }, index) => ({
    id: `block_${index}`,
    component,
    ...componentSchemas[component].parse(properties),
  }));
  return [
    { version: A2UI_VERSION, createSurface: { surfaceId, catalogId: CATALOG_ID } },
    {
      version: A2UI_VERSION,
      updateComponents: {
        surfaceId,
        components: [
          { id: 'root', component: 'Stack', children: children.map(({ id }) => id) },
          ...children,
        ],
      },
    },
  ];
}
