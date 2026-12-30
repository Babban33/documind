import { z } from 'zod';

/** A rectangle as fractions of the page or image, measured from the top left corner. */
export const boxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

/** Where a piece of text is in its original document. */
export const locationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('page'), page: z.number().int().positive() }),
  z.object({
    kind: z.literal('section'),
    headings: z.array(z.string()),
    /** Position of the first paragraph, counted from 1. */
    paragraph: z.number().int().positive(),
  }),
  z.object({ kind: z.literal('cells'), sheet: z.string().nullable(), range: z.string() }),
  z.object({
    kind: z.literal('lines'),
    start: z.number().int().positive(),
    end: z.number().int().positive(),
    headings: z.array(z.string()),
  }),
  z.object({ kind: z.literal('image') }),
]);

export type Box = z.infer<typeof boxSchema>;
export type SourceLocation = z.infer<typeof locationSchema>;

/** Recognised words below this are often wrong, so the interface marks them. */
export const lowConfidence = 60;

/** Links a range of characters in the text to a rectangle on the page or image. */
export interface TextBox extends Box {
  start: number;
  end: number;
  /** Recognition confidence from 0 to 100, for text that comes from OCR. */
  confidence?: number;
}
