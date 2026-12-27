/** Every failure that the interface can show, with what the user can do about it. */
const messages = {
  INVALID_REQUEST: { message: 'The request was not valid.' },
  FORBIDDEN: { message: 'This request is not allowed.' },
  NOT_FOUND: { message: 'This item no longer exists.', action: 'Refresh the page.' },
  UNAVAILABLE: {
    message: 'A background service is restarting.',
    action: 'Try again in a few seconds.',
  },
  DATABASE_NEWER: {
    message: 'Your library was created by a newer version of DocuMind.',
    action: 'Install the latest version.',
  },
  DATABASE_FAILED: {
    message: 'Your library could not be opened. Its files were not changed.',
    action: 'Restart DocuMind. If it still fails, restore a backup.',
  },
  INTERNAL: {
    message: 'Something went wrong.',
    action: 'Try again. If it keeps happening, restart DocuMind.',
  },
} as const satisfies Record<string, { message: string; action?: string }>;

export type ErrorCode = keyof typeof messages;

export interface ErrorDetails {
  code: ErrorCode;
  message: string;
  action?: string;
}

export function describeError(code: ErrorCode): ErrorDetails {
  return { code, ...messages[code] };
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(messages, value);
}

/** An expected failure. Its message is safe to show and contains no document content. */
export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, options?: ErrorOptions) {
    super(messages[code].message, options);
    this.name = 'AppError';
    this.code = code;
  }
}
