/** Frequent words of questions, which match almost every passage. */
const fillerWords = new Set(
  (
    'a about all also am an and any are as at be been but by can could did do does for from had has ' +
    'have how i if in into is it its me my of on or our please she should show so tell than that the ' +
    'their them then there these they this those to us was we were what when where which who whom ' +
    'whose why will with would you your'
  ).split(' '),
);
const maximumTerms = 40;

/** Quotes a term, so that nothing in it is read as an operator of the query language. */
const quote = (term: string) => `"${term.replaceAll('"', '""')}"`;

const hasWord = (text: string) => /[\p{L}\p{N}]/u.test(text);
const quoted = /["“”„]([^"“”„]+)["“”„]/g;

/** Whether a part of the query is in quotation marks, and must appear exactly like this. */
export const hasExactPhrase = (input: string) =>
  [...input.matchAll(quoted)].some(([, phrase = '']) => hasWord(phrase));

/**
 * Translates what a person typed into a query for the keyword index. Text in quotation marks must
 * appear exactly like this. Any other word is enough for a match, and more words rank higher.
 * Returns undefined if there is nothing to search for.
 */
export function toKeywordQuery(input: string): string | undefined {
  const phrases: string[] = [];
  const rest = input.replaceAll('\0', ' ').replace(quoted, (_match, phrase: string) => {
    if (hasWord(phrase)) phrases.push(phrase.trim());
    return ' ';
  });
  const words = [...new Set(rest.split(/\s+/).filter(hasWord))];
  const isFiller = (word: string) =>
    fillerWords.has(word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
  const useful = words.filter((word) => !isFiller(word));
  // "Who are you" consists only of frequent words, so they are all that can be searched.
  const terms = (useful.length > 0 || phrases.length > 0 ? useful : words).slice(0, maximumTerms);

  const required = phrases.slice(0, maximumTerms).map(quote).join(' AND ');
  const optional = terms.map(quote).join(' OR ');
  if (required && optional) return `(${required}) AND (${optional}) OR (${required})`;
  return required || optional || undefined;
}
