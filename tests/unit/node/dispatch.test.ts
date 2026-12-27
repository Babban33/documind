import { expect, test, vi } from 'vitest';
import { dispatch, type Handlers } from '../../../src/main/ipc/dispatch';
import { AppError } from '../../../src/shared/errors';

const info = { version: '1.0.0', platform: 'win32' };
const handlers = (run: () => typeof info) => ({ 'app.info': run }) as unknown as Handlers;

test('runs the handler for a valid request', async () => {
  const result = await dispatch(
    handlers(() => info),
    'app.info',
    {},
    vi.fn(),
  );
  expect(result).toEqual({ ok: true, value: info });
});

test.for([
  ['an unknown method', 'app.unknown', {}],
  ['an inherited property', 'constructor', {}],
  ['a method that is not text', { name: 'app.info' }, {}],
  ['missing input', 'app.info', undefined],
  ['unexpected input', 'app.info', { path: 'C:\\' }],
] as const)('rejects %s without running a handler', async ([, method, input]) => {
  const run = vi.fn(() => info);
  const result = await dispatch(handlers(run), method, input, vi.fn());
  expect(result).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
  expect(run).not.toHaveBeenCalled();
});

test('returns the message and suggested action of an expected failure', async () => {
  const failing = handlers(() => {
    throw new AppError('NOT_FOUND');
  });
  const report = vi.fn();
  expect(await dispatch(failing, 'app.info', {}, report)).toEqual({
    ok: false,
    error: {
      code: 'NOT_FOUND',
      message: 'This item no longer exists.',
      action: 'Refresh the page.',
    },
  });
  expect(report).not.toHaveBeenCalled();
});

test('hides the details of an unexpected failure', async () => {
  const failing = handlers(() => {
    throw new Error('C:\\Users\\someone\\secret.pdf');
  });
  const report = vi.fn();
  const result = await dispatch(failing, 'app.info', {}, report);
  expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
  expect(JSON.stringify(result)).not.toContain('secret');
  expect(report).toHaveBeenCalledOnce();
});
