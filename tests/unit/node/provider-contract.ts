import { describe, expect, test } from 'vitest';
import type { InferenceProvider, LoadRequest } from '../../../src/node-shared/inference';
import type { ModelKind } from '../../../src/shared/domain/models';

interface Contract {
  name: string;
  create: () => InferenceProvider | Promise<InferenceProvider>;
  models: Record<ModelKind, Pick<LoadRequest, 'path' | 'architecture'>>;
  skip?: boolean;
}

/** What the application expects from every engine. */
export function testProvider({ name, create, models, skip = false }: Contract): void {
  const request = (kind: ModelKind, contextSize = 2048): LoadRequest => ({
    kind,
    ...models[kind],
    device: 'cpu',
    contextSize,
    threads: 0,
  });

  describe.skipIf(skip)(`provider contract: ${name}`, () => {
    test('streams an answer and counts tokens', async () => {
      const provider = await create();
      await provider.load(request('llm'));
      const pieces: string[] = [];
      const messages = [
        { role: 'system', content: 'Answer in one word.' },
        { role: 'user', content: 'Repeat this word: orange' },
      ] as const;
      const result = await provider.generate(
        { messages: [...messages], maxTokens: 50, temperature: 0 },
        { onText: (text) => pieces.push(text) },
      );
      expect(result.text.toLowerCase()).toContain('orange');
      expect(pieces.join('').trim()).toBe(result.text.trim());
      expect(result.stopReason).toBe('end');
      expect(result.outputTokens).toBeGreaterThan(0);

      const [short = 0, long = 0] = await provider.countTokens('llm', ['one', 'one two three']);
      expect(long).toBeGreaterThan(short);
      await provider.stop();
    });

    test('continues a conversation', async () => {
      const provider = await create();
      await provider.load(request('llm'));
      const { text } = await provider.generate({
        messages: [
          { role: 'user', content: 'My favourite number is 7421.' },
          { role: 'assistant', content: 'I will remember 7421.' },
          { role: 'user', content: 'What is my favourite number, 7421 or 9000?' },
        ],
        maxTokens: 40,
        temperature: 0,
      });
      expect(text).toContain('7421');
      await provider.stop();
    });

    test('cancels and stays usable', async () => {
      const provider = await create();
      await provider.load(request('llm'));
      const controller = new AbortController();
      let pieces = 0;
      const long = provider.generate(
        {
          messages: [{ role: 'user', content: 'Count to 500: one two three four five six seven' }],
          maxTokens: 1500,
          temperature: 0,
        },
        {
          signal: controller.signal,
          onText: () => {
            pieces += 1;
            if (pieces === 3) controller.abort();
          },
        },
      );
      await expect(long).rejects.toMatchObject({ name: 'AbortError' });
      expect(pieces).toBeLessThan(20);

      const cut = await provider.generate({
        messages: [{ role: 'user', content: 'Write a long story about the sea and a ship' }],
        maxTokens: 5,
        temperature: 0,
      });
      expect(cut.stopReason).toBe('length');
      await provider.stop();
    });

    test('returns JSON that follows a schema', async () => {
      const provider = await create();
      await provider.load(request('llm'));
      const { text } = await provider.generate({
        messages: [{ role: 'user', content: 'Pune has 7400000 residents. Give the facts.' }],
        maxTokens: 100,
        temperature: 0,
        schema: {
          type: 'object',
          properties: {
            city: { type: 'string' },
            residents: { type: 'integer' },
            size: { enum: ['large', 'small'] },
          },
        },
      });
      const value = JSON.parse(text) as Record<string, unknown>;
      expect(value).toEqual({
        city: expect.any(String) as string,
        residents: expect.any(Number) as number,
        size: expect.stringMatching(/^(large|small)$/) as string,
      });
      await provider.stop();
    });

    test('explains a question that is too long', async () => {
      const provider = await create();
      await provider.load(request('llm'));
      const messages = [{ role: 'user' as const, content: 'word '.repeat(5000) }];
      await expect(
        provider.generate({ messages, maxTokens: 10, temperature: 0 }),
      ).rejects.toMatchObject({ code: 'PROMPT_TOO_LONG' });
      await provider.stop();
    });

    test('creates vectors that show similarity', async () => {
      const provider = await create();
      await provider.load(request('embedding'));
      const [question, answer, other, long] = await provider.embed([
        'How much money did the company make this year?',
        'This year the company made a lot of money',
        'Cats sleep on warm windowsills',
        'words '.repeat(5000),
      ]);
      if (!question || !answer || !other || !long) throw new Error('A vector is missing');
      const similarity = (a: Float32Array, b: Float32Array) =>
        a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);
      for (const vector of [question, answer, other, long]) {
        expect(vector).toHaveLength(question.length);
        expect(similarity(vector, vector)).toBeCloseTo(1, 4);
      }
      expect(similarity(question, answer)).toBeGreaterThan(similarity(question, other));
      expect(await provider.embed(['same text'])).toEqual(await provider.embed(['same text']));
      await provider.stop();
    });

    test('ranks passages by how well they answer', async () => {
      const provider = await create();
      await provider.load(request('reranker'));
      const scores = await provider.rank('annual revenue of the company', [
        'It rained on Tuesday',
        'The annual revenue of the company was 4 million',
        `The annual revenue ${'and more words '.repeat(3000)}`,
      ]);
      expect(scores).toHaveLength(3);
      for (const score of scores) expect(score >= 0 && score <= 1).toBe(true);
      expect(scores[1]).toBeGreaterThan(scores[0] ?? 1);
      await provider.stop();
    });

    test('needs a model to be loaded', async () => {
      const provider = await create();
      await expect(provider.embed(['text'])).rejects.toMatchObject({ code: 'UNAVAILABLE' });
      await provider.load(request('embedding'));
      await provider.unload('embedding');
      await expect(provider.embed(['text'])).rejects.toMatchObject({ code: 'UNAVAILABLE' });
      await provider.stop();
    });
  });
}
