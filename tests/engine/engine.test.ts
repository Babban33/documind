import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const models = {
  llm: join(root, 'models/Qwen3.5-2B-Q4_K_M.gguf'),
  embedding: join(root, 'models/nomic-embed-text-v1.5.Q8_0.gguf'),
  reranker: join(root, 'models/bge-reranker-v2-m3-Q4_K_M.gguf'),
};

const packagedApp = join(
  root,
  'release/engine-test',
  process.platform === 'win32' ? 'win-unpacked/engine-test.exe' : 'linux-unpacked/engine-test',
);
const electron = createRequire(import.meta.url)('electron') as string;
const targets = [
  { target: 'unpackaged', command: electron, args: [join(root, 'tests/engine/app/main.js')] },
  { target: 'packaged', command: packagedApp, args: [] },
];
const modes = [
  { mode: 'CPU', gpu: false },
  { mode: 'automatic GPU', gpu: 'auto' },
] as const;

interface Step {
  type: 'embed' | 'rank' | 'chat' | 'kill';
  [option: string]: unknown;
}

interface Report {
  packaged: boolean;
  log: string;
  results: Record<string, Record<string, unknown>>;
}

function runEngine(
  { command, args }: (typeof targets)[number],
  gpu: false | 'auto',
  steps: Step[],
): Promise<Report> {
  const request = Buffer.from(JSON.stringify({ gpu, steps })).toString('base64');
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, [...args, `--request=${request}`], { cwd: root });
    let output = '';
    child.stdout.on('data', (data: Buffer) => (output += data.toString()));
    child.stderr.on('data', (data: Buffer) => (output += data.toString()));
    child.on('error', reject);
    child.on('close', () => {
      const report = /REPORT:(.*)/.exec(output)?.[1];
      if (report) resolvePromise(JSON.parse(report) as Report);
      else reject(new Error(`The engine test app printed no report:\n${output.slice(-3000)}`));
    });
  });
}

describe.for(targets)('engine in a utility process ($target)', (app) => {
  const available = existsSync(app.command);

  test.skipIf(!available).for(modes)('starts and survives a crash: $mode', async ({ gpu }) => {
    const { packaged, results, log } = await runEngine(app, gpu, [{ type: 'kill' }]);

    expect(packaged).toBe(app.target === 'packaged');
    expect(results['init'], log).toMatchObject({ processType: 'utility', buildType: 'prebuilt' });
    expect(results['restart'], log).toMatchObject({ processType: 'utility' });
  });

  test.skipIf(!available || !existsSync(models.embedding))('creates embeddings', async () => {
    const { results } = await runEngine(app, 'auto', [
      {
        type: 'embed',
        modelPath: models.embedding,
        texts: [
          'search_query: how much money did we make',
          'search_document: Annual revenue grew to 4 million',
          'search_document: The cat sat on the mat',
        ],
      },
    ]);

    const { dimensions, similarities } = results['embed'] as {
      dimensions: number;
      similarities: [number, number];
    };
    expect(dimensions).toBe(768);
    expect(similarities[0]).toBeGreaterThan(similarities[1] + 0.1);
  });

  test.skipIf(!available || !existsSync(models.reranker))('ranks passages', async () => {
    const relevant = 'Annual revenue grew to 4 million';
    const { results } = await runEngine(app, 'auto', [
      {
        type: 'rank',
        modelPath: models.reranker,
        query: 'how much money did we make',
        documents: ['The cat sat on the mat', relevant, 'It rained on Tuesday'],
      },
    ]);

    expect(results['rank']).toEqual({ best: relevant });
  });

  test.skipIf(!available || !existsSync(models.llm)).for(modes)(
    'streams, cancels, returns JSON and unloads: $mode',
    async ({ gpu }) => {
      const { results } = await runEngine(app, gpu, [{ type: 'chat', modelPath: models.llm }]);

      const chat = results['chat'] as {
        answer: string;
        chunks: number;
        received: number;
        memoryMb: { loaded: number; after: number };
      };
      expect(chat).toMatchObject({ architecture: 'qwen35', json: { city: 'Pune' } });
      expect(chat.answer).toContain('Paris');
      expect(chat.chunks).toBeGreaterThan(0);
      expect(chat.received).toBeLessThan(50);
      expect(chat.memoryMb.after).toBeLessThan(chat.memoryMb.loaded);
    },
  );
});
