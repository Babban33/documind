import { Marked, type Token, type Tokens } from 'marked';
import { createElement, Fragment, type ReactNode } from 'react';
import type { Citation } from '@shared/domain/answer';
import { markPattern } from '@shared/domain/answer';
import { CitationMark } from './source-link';

/*
 * Answers are Markdown that a model wrote after it read untrusted documents. The parser only splits
 * the text into parts, and each part becomes an element here. There is no step in between that
 * produces HTML, so an answer cannot contain an active element, load an image or open an address.
 */

const parser = new Marked({
  extensions: [
    {
      name: 'mark',
      level: 'inline',
      start: (text) => {
        const index = text.search(markPattern);
        return index === -1 ? undefined : index;
      },
      tokenizer: (text) => {
        const match = new RegExp(`^${markPattern.source}`).exec(text);
        return match ? { type: 'mark', raw: match[0], value: match[1] } : undefined;
      },
    },
  ],
});

const statementMarks = {
  interpretation: {
    label: 'interpretation',
    title: 'The model gave no source for this statement.',
    className: 'text-text-muted',
  },
  unconfirmed: {
    label: 'not confirmed',
    title: 'A number or quotation in this statement is not in its source.',
    className: 'text-warning',
  },
};

export function Markdown({ text, citations }: { text: string; citations: Citation[] }) {
  const renderAll = (tokens: Token[] | undefined): ReactNode =>
    tokens?.map((token, index) => <Fragment key={index}>{render(token)}</Fragment>);

  /** The parts of a token, or its text if it has none. */
  const content = (token: { tokens?: Token[]; text?: string; raw: string }) =>
    token.tokens ? renderAll(token.tokens) : (token.text ?? token.raw);

  const render = (token: Token): ReactNode => {
    switch (token.type) {
      case 'space':
      case 'def':
        return null;
      case 'heading': {
        // The page and its sections already use the first two levels.
        const level = Math.min(6, (token as Tokens.Heading).depth + 2);
        return createElement(`h${level}`, { className: 'font-semibold' }, content(token));
      }
      case 'paragraph':
        return <p>{content(token)}</p>;
      case 'list':
        return <List list={token as Tokens.List} renderAll={renderAll} />;
      case 'table':
        return <DataTable table={token as Tokens.Table} renderAll={renderAll} />;
      case 'blockquote':
        return (
          <blockquote className="border-l-2 border-border-strong pl-3 text-text-muted">
            {content(token)}
          </blockquote>
        );
      case 'code':
        return (
          <pre className="overflow-x-auto rounded-md bg-surface-subtle p-3">
            <code>{(token as Tokens.Code).text}</code>
          </pre>
        );
      case 'hr':
        return <hr className="border-border" />;
      case 'strong':
        return <strong className="font-semibold">{content(token)}</strong>;
      case 'em':
        return <em>{content(token)}</em>;
      case 'del':
        return <del>{content(token)}</del>;
      case 'codespan':
        return (
          <code className="rounded bg-surface-subtle px-1">{(token as Tokens.Codespan).text}</code>
        );
      case 'br':
        return <br />;
      case 'mark':
        return <Mark value={String(token['value'])} citations={citations} />;
      case 'link':
        // Shows the words without the address, because the application never opens one.
        return content(token);
      case 'image':
        return (token as Tokens.Image).text;
      case 'html':
        return token.raw;
      default:
        return content(token);
    }
  };

  return (
    <div className="flex max-w-prose flex-col gap-3 break-words">
      {renderAll(parser.lexer(text))}
    </div>
  );
}

function Mark({ value, citations }: { value: string; citations: Citation[] }) {
  if (value === 'interpretation' || value === 'unconfirmed') {
    const { label, title, className } = statementMarks[value];
    return (
      <span title={title} className={`text-xs whitespace-nowrap italic ${className}`}>
        ({label})
      </span>
    );
  }
  const citation = citations.find(({ number }) => number === Number(value));
  return citation && <CitationMark number={citation.number} source={citation} />;
}

type RenderAll = (tokens: Token[] | undefined) => ReactNode;

function List({ list, renderAll }: { list: Tokens.List; renderAll: RenderAll }) {
  const items = list.items.map((item, index) => (
    <li key={index} className="pl-1">
      {renderAll(item.tokens)}
    </li>
  ));
  const className = 'flex flex-col gap-1 pl-5';
  return list.ordered ? (
    <ol start={Number(list.start) || 1} className={`list-decimal ${className}`}>
      {items}
    </ol>
  ) : (
    <ul className={`list-disc ${className}`}>{items}</ul>
  );
}

function DataTable({ table, renderAll }: { table: Tokens.Table; renderAll: RenderAll }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left">
        <thead className="bg-surface-subtle">
          <tr>
            {table.header.map((cell, index) => (
              <th key={index} scope="col" className="px-3 py-2 font-medium">
                {renderAll(cell.tokens)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {table.rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, column) => (
                <td key={column} className="px-3 py-2 align-top">
                  {renderAll(cell.tokens)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
