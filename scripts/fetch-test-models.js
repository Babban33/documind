// Downloads the models used by local tests into `models/`, which Git ignores. This is a developer
// tool: the application never downloads models.
//
// Usage: npm run models:fetch [-- name ...]
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';

const directory = resolve(import.meta.dirname, '..', 'models');
const maxAttempts = 40;
const retryDelayMs = 15_000;

const models = {
  'llm-small': {
    repository: 'unsloth/Qwen3.5-2B-GGUF',
    revision: 'f6d5376be1edb4d416d56da11e5397a961aca8ae',
    file: 'Qwen3.5-2B-Q4_K_M.gguf',
    sha256: 'aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223',
  },
  'llm-default': {
    repository: 'unsloth/Qwen3.5-4B-GGUF',
    revision: 'e87f176479d0855a907a41277aca2f8ee7a09523',
    file: 'Qwen3.5-4B-Q4_K_M.gguf',
    sha256: '00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4',
  },
  embedding: {
    repository: 'nomic-ai/nomic-embed-text-v1.5-GGUF',
    revision: '0188c9bf409793f810680a5a431e7b899c46104c',
    file: 'nomic-embed-text-v1.5.Q8_0.gguf',
    sha256: '3e24342164b3d94991ba9692fdc0dd08e3fd7362e0aacc396a9a5c54a544c3b7',
  },
  reranker: {
    repository: 'gpustack/bge-reranker-v2-m3-GGUF',
    revision: '3093af03b1a635e67b084b1d8c03c5f5e020fd05',
    file: 'bge-reranker-v2-m3-Q4_K_M.gguf',
    sha256: 'e186a244ed455b4ab66ec64339ce7427a6ae13f5c0b5e544de96e50f0f8b3673',
  },
};

async function hashOf(path) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

/** Downloads into `partial`, continuing from any bytes that are already there. */
async function download(url, partial) {
  const start = existsSync(partial) ? (await stat(partial)).size : 0;
  const response = await fetch(url, start > 0 ? { headers: { Range: `bytes=${start}-` } } : {});
  // The whole file is already present.
  if (response.status === 416) return;
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);

  const resumed = response.status === 206;
  await pipeline(
    Readable.fromWeb(response.body),
    createWriteStream(partial, { flags: resumed ? 'a' : 'w' }),
  );
}

async function fetchModel(name) {
  const model = models[name];
  if (!model) {
    throw new Error(`Unknown model "${name}". Choose from: ${Object.keys(models).join(', ')}`);
  }

  const target = join(directory, model.file);
  if (existsSync(target)) {
    if ((await hashOf(target)) !== model.sha256) {
      throw new Error(`${target} does not match its checksum. Remove it and try again.`);
    }
    console.log(`${name}: already present`);
    return;
  }

  const url = `https://huggingface.co/${model.repository}/resolve/${model.revision}/${model.file}`;
  const partial = `${target}.part`;
  console.log(`${name}: downloading ${model.file}`);
  for (let attempt = 1; ; attempt += 1) {
    try {
      await download(url, partial);
      break;
    } catch (error) {
      if (attempt === maxAttempts) throw new Error(`${name}: download failed`, { cause: error });
      console.log(`${name}: interrupted, trying again (${attempt}/${maxAttempts - 1})`);
      await delay(retryDelayMs);
    }
  }

  if ((await hashOf(partial)) !== model.sha256) {
    await rm(partial);
    throw new Error(`${name}: the download does not match its checksum and was removed`);
  }
  await rename(partial, target);
  console.log(`${name}: verified`);
}

await mkdir(directory, { recursive: true });
const requested = process.argv.slice(2);
const results = await Promise.allSettled(
  (requested.length > 0 ? requested : Object.keys(models)).map(fetchModel),
);
for (const { reason } of results.filter(({ status }) => status === 'rejected')) {
  console.error(reason);
  process.exitCode = 1;
}
