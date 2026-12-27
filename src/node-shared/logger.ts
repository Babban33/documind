import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const maximumSize = 1024 * 1024;
const filesToKeep = 3;

/**
 * Details for a log entry. Text is limited to fixed codes and names from the source code. Never pass
 * document text, questions, file names or paths.
 */
export type LogDetails = Record<string, number | boolean | string | undefined>;

export interface Logger {
  info(event: string, details?: LogDetails): void;
  error(event: string, error: unknown, details?: LogDetails): void;
}

/** Reduces an error to its type, code and source position. Messages may contain private data. */
export function describeForLog(error: unknown): LogDetails {
  if (!(error instanceof Error)) return { type: typeof error };
  const { code } = error as { code?: unknown };
  const position = error.stack
    ?.split('\n')
    .find((line) => line.trimStart().startsWith('at '))
    ?.match(/([\w.-]+\.[cm]?js:\d+:\d+)/)?.[1];
  return {
    type: error.name,
    code: typeof code === 'string' || typeof code === 'number' ? code : undefined,
    position,
    ...(error.cause ? { cause: JSON.stringify(describeForLog(error.cause)) } : {}),
  };
}

export function createLogger(folder: string, processName: string): Logger {
  const file = join(folder, `${processName}.log`);
  mkdirSync(folder, { recursive: true });

  const rotate = () => {
    if (!existsSync(file) || statSync(file).size < maximumSize) return;
    rmSync(`${file}.${filesToKeep}`, { force: true });
    for (let i = filesToKeep - 1; i > 0; i -= 1) {
      if (existsSync(`${file}.${i}`)) renameSync(`${file}.${i}`, `${file}.${i + 1}`);
    }
    renameSync(file, `${file}.1`);
  };

  const write = (level: string, event: string, details: LogDetails) => {
    try {
      rotate();
      const entry = { time: new Date().toISOString(), level, event, ...details };
      appendFileSync(file, `${JSON.stringify(entry)}\n`);
    } catch {
      // A full disk or a locked log file must not stop the application.
    }
  };

  return {
    info: (event, details = {}) => write('info', event, details),
    error: (event, error, details = {}) =>
      write('error', event, { ...details, ...describeForLog(error) }),
  };
}
