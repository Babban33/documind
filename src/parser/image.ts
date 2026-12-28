import type { Extractor } from './extractor';
import { openPicture } from './picture';

/** Checks that the image can be opened. Text recognition reads it later. */
export const extractImage: Extractor = async (path, { emit }) => {
  await openPicture(path);
  await emit({ progress: 1, segments: [{ text: '', location: { kind: 'image' } }] });
  return { unitCount: null, pagesToRecognise: [1] };
};
