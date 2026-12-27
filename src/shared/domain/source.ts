import { z } from 'zod';
import { locationSchema, type SourceLocation } from './location';

/** The place in the user's documents that a statement or value comes from. */
export const sourceSchema = z
  .object({
    /** Null if the document is not in the library any more. */
    documentId: z.number().int().positive().nullable(),
    documentName: z.string(),
    folderPath: z.string(),
    versionNumber: z.number().int().positive(),
    location: locationSchema,
    /** The exact text of the source. */
    excerpt: z.string(),
  })
  .strict();

export type Source = z.infer<typeof sourceSchema>;

/** Names a location the way a person would look for it. */
export function describeLocation(location: SourceLocation): string {
  switch (location.kind) {
    case 'page':
      return `Page ${location.page}`;
    case 'section':
      return [...location.headings, `paragraph ${location.paragraph}`].join(', ');
    case 'cells':
      return location.sheet === null
        ? `Cells ${location.range}`
        : `Sheet ${location.sheet}, cells ${location.range}`;
    case 'lines': {
      const { start, end, headings } = location;
      const lines = start === end ? `line ${start}` : `lines ${start} to ${end}`;
      return headings.length > 0
        ? [...headings, lines].join(', ')
        : lines.replace(/^l/, (letter) => letter.toUpperCase());
    }
    case 'image':
      return 'Image';
  }
}
