import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Extractor } from '../../../src/parser/extractor';
import type { ExtractionPart } from '../../../src/shared/domain/extraction';
import { temporaryFolder } from './temporary-folder';

/** Runs a reader on the given content and collects everything it reports. */
export async function extractWith(
  extractor: Extractor,
  content: Buffer | string,
  options: { signal?: AbortSignal } = {},
) {
  const path = join(temporaryFolder(), 'file');
  await writeFile(path, content);
  const parts: ExtractionPart[] = [];
  const result = await extractor(path, {
    signal: options.signal ?? new AbortController().signal,
    emit: (part) => {
      parts.push(part);
      return Promise.resolve();
    },
    name: 'file.name',
    resourcesFolder: '',
  });
  return { result, parts, segments: parts.flatMap(({ segments = [] }) => segments) };
}
