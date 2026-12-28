/** Folders inside the data folder that belong to restoring a backup. */
export const restoreFolders = {
  /** Being filled. Worthless if the work stops before its end. */
  incomplete: 'restoring',
  /** Complete and checked. The core process puts it in place at its next start. */
  ready: 'restored',
  /** The library that was replaced. */
  previous: 'previous',
} as const;
