// Measures sqlite-vec search time. It scans every vector, so random data gives realistic timings.
// Usage: npm run bench:vectors
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';

const dimensions = 768;
const queries = 15;
const directory = mkdtempSync(join(tmpdir(), 'documind-bench-'));

function randomVector() {
  const vector = Float32Array.from({ length: dimensions }, () => Math.random() * 2 - 1);
  const length = Math.hypot(...vector);
  return vector.map((value) => value / length);
}

const formats = {
  float32: { column: 'float', parameter: '?', encode: (v) => Buffer.from(v.buffer) },
  int8: {
    column: 'int8',
    parameter: 'vec_int8(?)',
    // Unit vectors have small components, so scale them up to use more of the int8 range.
    encode: (v) =>
      Buffer.from(
        Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round(x * 1016)))).buffer,
      ),
  },
};

function measure(count, format) {
  const { column, parameter, encode } = formats[format];
  const file = join(directory, `${count}-${format}.db`);
  const db = new Database(file);
  sqliteVec.load(db);
  db.pragma('journal_mode = WAL');
  db.exec(`CREATE VIRTUAL TABLE vectors USING vec0(
    id INTEGER PRIMARY KEY, document INTEGER, embedding ${column}[${dimensions}] distance_metric=cosine)`);

  const pool = Array.from({ length: 512 }, () => encode(randomVector()));
  const insert = db.prepare(`INSERT INTO vectors VALUES (?, ?, ${parameter})`);
  const insertStart = performance.now();
  db.transaction(() => {
    for (let i = 0; i < count; i += 1) {
      insert.run(BigInt(i + 1), BigInt(i % 1000), pool[i % pool.length]);
    }
  })();
  const insertSeconds = (performance.now() - insertStart) / 1000;
  db.pragma('wal_checkpoint(TRUNCATE)');

  const median = (filter) => {
    const search = db.prepare(
      `SELECT id, distance FROM vectors WHERE embedding MATCH ${parameter} AND k = 50 ${filter}
       ORDER BY distance`,
    );
    search.all(encode(randomVector()));
    const times = Array.from({ length: queries }, () => {
      const query = encode(randomVector());
      const start = performance.now();
      search.all(query);
      return performance.now() - start;
    });
    return Math.round(times.sort((a, b) => a - b)[Math.floor(queries / 2)]);
  };

  const result = {
    vectors: count,
    format,
    'search (ms)': median(''),
    'search 10% of documents (ms)': median('AND document < 100'),
    'insert (s)': Number(insertSeconds.toFixed(1)),
    'file (MB)': Math.round(statSync(file).size / 1e6),
  };
  db.close();
  return result;
}

try {
  console.table(
    [10_000, 100_000].flatMap((count) =>
      Object.keys(formats).map((format) => measure(count, format)),
    ),
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
