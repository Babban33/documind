import { join } from 'node:path';
import { expect, test } from 'vitest';
import { KeywordIndex } from '../../src/core/search/keyword-index';
import { ExactVectorIndex } from '../../src/core/search/vector-index';
import { setUpSearch } from '../unit/node/search-set-up';
import { temporaryFolder } from '../unit/node/temporary-folder';

const documents = 1000;
const passagesEach = 100;
const dimensions = 768;
const targetMs = 500;

const words =
  'budget revenue machine customer region north south project report cost energy water team plan market price order month quality risk'.split(
    ' ',
  );
const pick = () => words[Math.floor(Math.random() * words.length)] ?? '';
const passage = (index: number) =>
  `Passage ${index} ${Array.from({ length: 180 }, pick).join(' ')} code-${index}`;

function randomVector(): Buffer {
  const values = Float32Array.from({ length: dimensions }, () => Math.random() - 0.5);
  const length = Math.hypot(...values);
  return Buffer.from(values.map((value) => value / length).buffer);
}

test('finds passages among 100,000 within the target', () => {
  const { db } = setUpSearch(join(temporaryFolder(), 'library.db'));
  const { $client: client } = db;
  client.exec(`INSERT INTO blobs (hash, size) VALUES ('b', 1)`);
  const insert = {
    document: client.prepare(
      `INSERT INTO documents (id, name, type, source_path, source_size, source_modified_at, status)
       VALUES (?, ?, ?, ?, 1, ?, 'ready')`,
    ),
    version: client.prepare(
      `INSERT INTO document_versions (id, document_id, number, blob_hash) VALUES (?, ?, 1, 'b')`,
    ),
    segment: client.prepare(
      `INSERT INTO segments (id, version_id, ordinal, text, location) VALUES (?, ?, 0, '', '{}')`,
    ),
    chunk: client.prepare(
      `INSERT INTO chunks (version_id, document_id, segment_id, ordinal, start, end, text, hash, location)
       VALUES (?, ?, ?, ?, 0, 1, ?, ?, '{"kind":"image"}')`,
    ),
    vector: client.prepare(
      `INSERT INTO embeddings (chunk_hash, model_hash, vector) VALUES (?, 'model', ?)`,
    ),
  };
  const index = new ExactVectorIndex(db);
  index.prepare('model', dimensions);
  client.transaction(() => {
    for (let id = 1; id <= documents; id += 1) {
      insert.document.run(id, `d${id}`, id % 10 === 0 ? 'csv' : 'pdf', `/${id}`, id);
      insert.version.run(id, id);
      insert.segment.run(id, id);
      for (let ordinal = 0; ordinal < passagesEach; ordinal += 1) {
        const hash = `${id}-${ordinal}`.padStart(64, '0');
        insert.chunk.run(id, id, id, ordinal, passage(id * passagesEach + ordinal), hash);
        insert.vector.run(hash, randomVector());
      }
    }
  })();

  // In use, SQLite moves new data into the main file every few megabytes.
  client.pragma('wal_checkpoint(TRUNCATE)');

  const keywords = new KeywordIndex(db);
  const question = 'What was the revenue in the north region?';
  const searches = {
    meaning: () => index.search('model', randomVector(), {}, 50),
    'meaning, most documents': () => index.search('model', randomVector(), { types: ['pdf'] }, 50),
    'meaning, one type': () => index.search('model', randomVector(), { types: ['csv'] }, 50),
    'meaning, one document': () => index.search('model', randomVector(), { documentIds: [7] }, 50),
    'three frequent words': () => keywords.search(question, {}, 50),
    'whether all have vectors': () => [index.isComplete('model')],
    'one rare word': () => keywords.search('code-4242', {}, 50),
  };
  const medians: Record<string, number> = {};
  for (const [name, search] of Object.entries(searches)) {
    expect(search().length).toBeGreaterThan(0);
    const times = Array.from({ length: 7 }, () => {
      const start = performance.now();
      search();
      return performance.now() - start;
    }).sort((a, b) => a - b);
    medians[name] = Math.round(times[3] ?? 0);
  }
  console.table(medians);
  for (const time of Object.values(medians)) expect(time).toBeLessThan(targetMs);
});
