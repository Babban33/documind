import { getLlama, LlamaChatSession, QwenChatWrapper } from 'node-llama-cpp';

let llama;
const memory = () => Math.round(process.memoryUsage().rss / 2 ** 20);

const handlers = {
  async init({ gpu }) {
    llama = await getLlama({ gpu, build: 'never', skipDownload: true });
    return {
      gpu: llama.gpu,
      buildType: llama.buildType,
      devices: await llama.getGpuDeviceNames(),
      processType: process.type,
    };
  },

  async embed({ modelPath, texts }) {
    const model = await llama.loadModel({ modelPath });
    const context = await model.createEmbeddingContext();
    const vectors = [];
    for (const text of texts) vectors.push(await context.getEmbeddingFor(text));
    const similarities = vectors.slice(1).map((v) => vectors[0].calculateCosineSimilarity(v));
    const dimensions = vectors[0].vector.length;
    await model.dispose();
    return { dimensions, similarities };
  },

  async rank({ modelPath, query, documents }) {
    const model = await llama.loadModel({ modelPath });
    const context = await model.createRankingContext();
    const ranked = await context.rankAndSort(query, documents);
    await model.dispose();
    return { best: ranked[0].document };
  },

  async chat({ modelPath }) {
    const before = memory();
    let mark = performance.now();
    const lap = () => {
      const elapsed = Math.round(performance.now() - mark);
      mark = performance.now();
      return elapsed;
    };

    const model = await llama.loadModel({ modelPath });
    const context = await model.createContext({ contextSize: 2048 });
    const loadMs = lap();
    const session = new LlamaChatSession({
      contextSequence: context.getSequence(),
      chatWrapper: new QwenChatWrapper({ variation: '3.5', thoughts: 'discourage' }),
    });

    const chunks = [];
    const answer = await session.prompt('What is the capital of France? Answer in one word.', {
      maxTokens: 40,
      temperature: 0,
      onTextChunk: (text) => chunks.push(text),
    });
    const answerMs = lap();

    const cancellation = new AbortController();
    let received = 0;
    const partial = await session.prompt('Count from 1 to 500, separated by commas.', {
      maxTokens: 2000,
      signal: cancellation.signal,
      stopOnAbortSignal: true,
      onTextChunk: () => {
        received += 1;
        if (received === 10) cancellation.abort();
      },
    });
    const cancelMs = lap();

    session.resetChatHistory();
    const grammar = await llama.createGrammarForJsonSchema({
      type: 'object',
      properties: { city: { type: 'string' }, population: { type: 'integer' } },
    });
    const json = await session.prompt(
      'Extract the city and its population as JSON: "Pune has 7400000 residents."',
      { grammar, maxTokens: 80, temperature: 0 },
    );
    const jsonMs = lap();

    const loaded = memory();
    const architecture = model.fileInfo.metadata.general.architecture;
    await model.dispose();
    return {
      architecture,
      answer,
      chunks: chunks.length,
      partialLength: partial.length,
      received,
      json: grammar.parse(json),
      gpuLayers: model.gpuLayers,
      memoryMb: { before, loaded, after: memory() },
      ms: { load: loadMs, answer: answerMs, cancel: cancelMs, json: jsonMs },
    };
  },
};

process.parentPort.on('message', ({ data }) => {
  handlers[data.type](data)
    .catch((error) => ({ error: error.stack ?? String(error) }))
    .then((result) => process.parentPort.postMessage(result));
});
