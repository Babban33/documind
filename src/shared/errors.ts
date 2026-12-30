/** Every failure that the interface can show, with what the user can do about it. */
const messages = {
  INVALID_REQUEST: { message: 'The request was not valid.' },
  FORBIDDEN: { message: 'This request is not allowed.' },
  NOT_FOUND: { message: 'This item no longer exists.', action: 'Refresh the page.' },
  UNAVAILABLE: {
    message: 'A background service is restarting.',
    action: 'Try again in a few seconds.',
  },
  UNSUPPORTED_TYPE: {
    message: 'DocuMind cannot read this type of file.',
    action: 'Use PDF, Word (DOCX), Excel, CSV, text, Markdown, PNG, JPEG or WebP files.',
  },
  CONTENT_MISMATCH: {
    message: 'The content does not match the type that the file name gives.',
    action: 'Open the file in its own application, save it again and add it once more.',
  },
  FILE_TOO_LARGE: {
    message: 'The file is larger than DocuMind can process.',
    action: 'Split it into smaller files.',
  },
  FILE_EMPTY: { message: 'The file is empty.' },
  FILE_UNREADABLE: {
    message: 'The file could not be read.',
    action: 'Check that it still exists, that you may open it and that no other program locks it.',
  },
  FILE_ENCRYPTED: {
    message: 'The file is protected with a password.',
    action: 'Save a copy without a password and add that copy.',
  },
  FILE_DAMAGED: {
    message: 'The file is damaged and could not be read.',
    action: 'Open it in its own application, save a new copy and add that copy.',
  },
  TOO_MANY_PAGES: {
    message: 'The document has more than 5,000 pages.',
    action: 'Split it into smaller files.',
  },
  TIMED_OUT: {
    message: 'Reading the file took too long and was stopped.',
    action: 'Process the document again. If it fails again, split it into smaller files.',
  },
  DUPLICATE: { message: 'The same content is already in your library.' },
  ALREADY_IMPORTED: { message: 'This file is already in your library and has not changed.' },
  LINK_OUTSIDE: {
    message: 'This is a link to a place outside the folder that you chose.',
    action: 'Add the original file or folder.',
  },
  NO_TEXT: {
    message: 'There is no text to summarise.',
    action: 'Wait until your documents are ready, or check that they contain text.',
  },
  TABLE_UNCONFIRMED: {
    message: 'This table was read from the layout of a page and nobody has checked it yet.',
    action: 'Compare it with the document and confirm it first.',
  },
  NOT_ENOUGH_DATA: {
    message: 'There are not enough values for this calculation.',
    action: 'Choose other rows or columns.',
  },
  CHART_NO_NUMBERS: {
    message: 'There are no numbers to calculate with.',
    action: 'Choose a column that contains numbers.',
  },
  CHART_NO_LABELS: {
    message: 'The chart needs a column that names its bars or points.',
    action: 'Choose a column with names or dates.',
  },
  CHART_NO_ROWS: {
    message: 'No row of the table matches these conditions.',
    action: 'Change or remove a condition.',
  },
  CHART_MIXED_UNITS: {
    message: 'These values have different units, so they cannot be calculated or drawn together.',
    action: 'Choose columns with the same unit.',
  },
  CHART_NEGATIVE_SHARES: {
    message: 'A pie chart cannot show negative values.',
    action: 'Choose a bar chart instead.',
  },
  CHART_NO_SHARES: {
    message: 'A pie chart shows the parts of one total.',
    action: 'Choose totals of one column without a division, or a bar chart.',
  },
  CHART_NOT_UNDERSTOOD: {
    message: 'The model found no numbers in this table that suit the description.',
    action: 'Name the columns of the table, or choose them yourself.',
  },
  FILTER_NOT_A_NUMBER: {
    message: 'This condition needs a number.',
    action: 'Write a number such as 1200.',
  },
  DISK_FULL: {
    message: 'There is not enough free disk space.',
    action: 'Free some space, then try again.',
  },
  LANGUAGE_INVALID: {
    message: 'This is not a language file that text recognition can use.',
    action: 'Choose a file named like "deu.traineddata" from the Tesseract project.',
  },
  OPEN_FAILED: {
    message: 'No application could open the file.',
    action: 'Choose a default application for this type of file in your system settings.',
  },
  MODEL_NONE: {
    message: 'No model is installed for this.',
    action: 'Add a model file in the settings.',
  },
  MODEL_MISSING: {
    message: 'The model file was moved, changed or deleted.',
    action: 'Add the file again in the settings.',
  },
  MODEL_INVALID: {
    message: 'This is not a complete GGUF model file.',
    action: 'Get the file again and compare its size with the original.',
  },
  MODEL_UNSUPPORTED: {
    message: 'DocuMind cannot run this type of model.',
    action: 'Choose a text, embedding or reranking model in the GGUF format.',
  },
  MODEL_SPLIT: {
    message: 'This model consists of several files.',
    action: 'Choose a model in one file, or join the files with the tools of llama.cpp.',
  },
  MODEL_FAILED: {
    message: 'The model could not be loaded or stopped unexpectedly.',
    action: 'Try again. If it fails again, choose a smaller model or a smaller context size.',
  },
  PROMPT_TOO_LONG: {
    message: 'The question and its passages are longer than the model can consider at once.',
    action: 'Ask a shorter question, or choose a larger context size in the settings.',
  },
  MODEL_TOO_LARGE: {
    message: 'This model needs more memory than DocuMind may use on this computer.',
    action: 'Choose a smaller model, or raise the memory limit in the settings.',
  },
  MEMORY_LOW: {
    message: 'There is not enough free memory for the model at the moment.',
    action: 'Close other applications, or choose a smaller model in the settings.',
  },
  BACKUP_INVALID: {
    message: 'This folder is not a DocuMind backup.',
    action: 'Choose the folder whose name starts with "DocuMind backup".',
  },
  BACKUP_DAMAGED: {
    message: 'This backup is damaged or incomplete. Your library was not changed.',
    action: 'Copy the backup again from where you keep it, or choose another one.',
  },
  BACKUP_NEWER: {
    message: 'This backup was made by a newer version of DocuMind.',
    action: 'Install the latest version.',
  },
  BACKUP_UNREADABLE: {
    message: 'The backup could not be read. Your library was not changed.',
    action: 'Check that its drive is connected, then try again.',
  },
  BACKUP_NOT_WRITTEN: {
    message: 'The backup could not be written to this folder.',
    action: 'Check that the drive is connected and that you may write to it, then try again.',
  },
  BACKUP_INSIDE: {
    message: 'A backup inside the folder of DocuMind would not protect your library.',
    action: 'Choose another folder, best on another drive.',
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
