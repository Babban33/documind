import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import { dispatch } from '../../../src/main/ipc/dispatch';
import { contract, type Method } from '../../../src/shared/ipc/contract';

const methods = Object.keys(contract) as Method[];

/** Every object inside a schema, with the way to it. */
function* objectsIn(schema: z.ZodTypeAny, path: string): Generator<[string, z.AnyZodObject]> {
  if (schema instanceof z.ZodObject) {
    const object = schema as z.AnyZodObject;
    yield [path, object];
    for (const [key, value] of Object.entries(object.shape as z.ZodRawShape)) {
      yield* objectsIn(value, `${path}.${key}`);
    }
  } else if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) {
    yield* objectsIn((schema as z.ZodOptional<z.ZodTypeAny>).unwrap(), path);
  } else if (schema instanceof z.ZodArray) {
    yield* objectsIn((schema as z.ZodArray<z.ZodTypeAny>).element, `${path}[]`);
  } else if (schema instanceof z.ZodEffects) {
    yield* objectsIn((schema as z.ZodEffects<z.ZodTypeAny>).innerType(), path);
  } else if (schema instanceof z.ZodUnion || schema instanceof z.ZodDiscriminatedUnion) {
    const { options } = schema as unknown as { options: z.ZodTypeAny[] };
    for (const option of options) yield* objectsIn(option, path);
  }
}
const objects = methods.flatMap((method) => [...objectsIn(contract[method].input, method)]);

test('no request accepts a path, an address or a command', () => {
  expect(objects.length).toBeGreaterThan(methods.length);
  const names = objects.flatMap(([path, { shape }]) =>
    Object.keys(shape as object).map((key) => `${path}.${key}`),
  );
  const suspicious =
    /\.[^.]*(path|file|folder|directory|url|uri|address|command|script|sql)[^.]*$/i;
  // Folders of the library are given by their number, and the setting is only on or off.
  expect(
    names.filter((name) => suspicious.test(name) && !/\.(folderIds?|watchNewFolders)$/.test(name)),
  ).toEqual([]);
});

test('requests refuse what they do not know', () => {
  // A location comes from a stored citation. Unknown parts of it are dropped.
  const open = objects.filter(
    ([path, object]) => object._def.unknownKeys !== 'strict' && !path.endsWith('.target'),
  );
  expect(open.map(([path]) => path)).toEqual([]);
});

const hostile: unknown[] = [
  undefined,
  null,
  '../../etc/passwd',
  42,
  [],
  { path: 'C:\\Windows\\win.ini' },
  { documentId: '1; DROP TABLE documents; --' },
  { documentId: -1 },
  { documentId: 1.5 },
  { documentId: Number.MAX_VALUE },
  { documentIds: [] },
  { conversationId: { $gt: 0 } },
  { theme: 'dark', dataFolder: 'C:\\' },
  { code: ['eng'] },
  JSON.parse('{"__proto__": {"admin": true}, "constructor": 1}'),
];

test.each(methods)('%s runs for no hostile request', async (method) => {
  const run = vi.fn();
  for (const input of hostile) {
    const result = await dispatch(run, method, input, vi.fn());
    expect(result, JSON.stringify(input)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_REQUEST' },
    });
  }
  expect(run).not.toHaveBeenCalled();
  expect(({} as { admin?: boolean }).admin).toBeUndefined();
});
