/** A language that text recognition can read. */
export interface RecognitionLanguage {
  /** The code in the name of the language file, such as "eng". */
  code: string;
  name: string;
  /** Comes with the application and cannot be removed. */
  builtIn: boolean;
}

const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
const special: Record<string, string> = {
  chi_sim: 'Chinese (simplified)',
  chi_tra: 'Chinese (traditional)',
};

export function languageName(code: string): string {
  const known = special[code];
  if (known) return known;
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}
