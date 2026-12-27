// Measures load time, memory and speed for each language model in `models/`, on the CPU and the GPU.
// Every run uses a new process so that results do not affect each other.
// Usage: npm run bench:models [-- name-filter]
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getLlama } from 'node-llama-cpp';

const directory = resolve(import.meta.dirname, '..', 'models');
const promptTokens = 1024;
const generatedTokens = 48;

async function measure(file, gpu) {
  const llama = await getLlama({ gpu, build: 'never', skipDownload: true });
  const start = performance.now();
  const model = await llama.loadModel({ modelPath: join(directory, file) });
  const context = await model.createContext({ contextSize: 4096 });
  const loadSeconds = (performance.now() - start) / 1000;

  const sequence = context.getSequence();
  const text = 'The annual report lists revenue, costs and staff numbers for each region. ';
  const tokens = model.tokenize(text.repeat(200)).slice(0, promptTokens);

  // The first evaluation prepares the engine, for example by compiling GPU shaders.
  const warmupStart = performance.now();
  await sequence.evaluateWithoutGeneratingNewTokens(tokens.slice(0, 64));
  const warmupSeconds = (performance.now() - warmupStart) / 1000;
  await sequence.clearHistory();

  const promptStart = performance.now();
  await sequence.evaluateWithoutGeneratingNewTokens(tokens);
  const promptSeconds = (performance.now() - promptStart) / 1000;

  // The first token also includes evaluating the input, so start timing after it.
  const output = sequence.evaluate(model.tokenize(' In summary,'), {
    temperature: 0,
    yieldEogTokens: true,
  });
  await output.next();
  const generationStart = performance.now();
  for (let i = 0; i < generatedTokens; i += 1) await output.next();
  const generationSeconds = (performance.now() - generationStart) / 1000;

  return {
    model: file.replace('.gguf', ''),
    device: llama.gpu || 'cpu',
    'load (s)': Number(loadSeconds.toFixed(1)),
    'warm-up (s)': Number(warmupSeconds.toFixed(1)),
    'prompt (tokens/s)': Math.round(promptTokens / promptSeconds),
    'generation (tokens/s)': Number((generatedTokens / generationSeconds).toFixed(1)),
    'process memory (GB)': Number((process.memoryUsage().rss / 2 ** 30).toFixed(1)),
  };
}

const [first, device] = process.argv.slice(2);
if (device) {
  const result = await measure(first, device === 'cpu' ? false : device);
  process.stdout.write(`RESULT:${JSON.stringify(result)}\n`, () => process.exit(0));
} else {
  const files = readdirSync(directory).filter(
    (file) => file.endsWith('.gguf') && !/embed|rerank/i.test(file) && file.includes(first ?? ''),
  );
  const rows = files.flatMap((file) =>
    ['cpu', 'vulkan'].map((name) => {
      const run = spawnSync(process.execPath, [import.meta.filename, file, name], {
        encoding: 'utf8',
      });
      const result = /RESULT:(.*)/.exec(run.stdout)?.[1];
      return result
        ? JSON.parse(result)
        : { model: file, device: name, error: run.stderr.trim().split('\n').at(-1) };
    }),
  );
  console.table(rows);
}
