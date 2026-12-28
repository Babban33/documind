import { writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { TableQuestions } from '../../src/core/answering/table-questions';
import type { CellValue, TableColumn } from '../../src/shared/domain/documents';
import { numberColumn, setUpTables, textColumn } from '../unit/node/table-set-up';
import { hasModels, setUpRealLibrary } from './library';

const tables: Record<string, { columns: TableColumn[]; rows: CellValue[][] }> = {
  'orders.csv': {
    columns: [
      { name: 'Date', type: 'date' },
      textColumn('Customer'),
      textColumn('Product'),
      numberColumn('Quantity'),
      numberColumn('Amount', '€'),
    ],
    rows: [
      ['2025-01-14', 'Brightwater', 'Desk', 4, 1600],
      ['2025-01-20', 'Kestrel', 'Lamp', 10, 350],
      ['2025-02-03', 'Brightwater', 'Lamp', 6, 210],
      ['2025-02-17', 'Orchard', 'Desk', 2, 800],
      ['2025-03-05', 'Kestrel', 'Chair', 12, 1080],
      ['2025-03-21', 'Orchard', 'Desk', 5, 2000],
    ],
  },
  'headcount.xlsx': {
    columns: [
      textColumn('Department'),
      numberColumn('2023'),
      numberColumn('2024'),
      numberColumn('2025'),
    ],
    rows: [
      ['Engineering', 24, 31, 38],
      ['Support', 12, 14, 15],
      ['Marketing', 7, 9, 8],
    ],
  },
  'energy.csv': {
    columns: [
      textColumn('Month'),
      textColumn('Building'),
      numberColumn('Electricity (kWh)'),
      numberColumn('Occupancy', '%'),
    ],
    rows: [
      ['Jan 2025', 'Tower', 5200, 81],
      ['Jan 2025', 'Annex', 1900, 60],
      ['Feb 2025', 'Tower', 4800, 85],
      ['Feb 2025', 'Annex', 1750, 64],
      ['Mar 2025', 'Tower', 4100, 88],
      ['Mar 2025', 'Annex', 1500, 70],
    ],
  },
};

/** Every question with what its answer must say. Undefined if no table can answer it. */
const cases: ['calculation' | 'chart', string, RegExp | undefined][] = [
  ['calculation', 'What is the total amount of all orders?', /€6,040/],
  ['calculation', 'What is the average amount of the orders of Kestrel?', /€715/],
  ['calculation', 'How many orders are for a desk?', /: 3\*\*/],
  ['calculation', 'What was the highest order amount?', /€2,000[^]*Orchard/],
  ['calculation', 'How much did Orchard order in total?', /€2,800/],
  ['calculation', 'How many lamps were ordered?', /: 16\*\*/],
  ['calculation', 'What is the total amount of the orders in February 2025?', /€1,010/],
  ['calculation', 'How many employees worked in support in 2024?', /2024[^]*: 14\*\*/],
  ['calculation', 'What was the lowest electricity use of the tower?', /4,100[^]*Mar 2025/],
  ['calculation', 'What is the average occupancy of the annex?', /64.67/],
  ['calculation', 'Wie hoch ist die Summe aller Bestellungen?', /€6,040/],
  ['calculation', 'What is the total rainfall in Lisbon?', undefined],
  ['chart', 'Show the order amount of each customer as a pie chart.', /Orchard with €2,800/],
  ['chart', 'Draw a line chart of the order amounts per month.', /from €1,950 to €3,080/],
  ['chart', 'Plot how the headcount developed over the years.', /from 43 to 61/],
  ['chart', 'Show the electricity of each building as bars.', /14,100 for Tower/],
  ['chart', 'Draw the electricity use of the tower over time.', /from 5,200 to 4,100/],
  ['chart', 'Draw the electricity per month with one line for each building.', /and Building/],
  ['chart', 'Show the distribution of the order amounts.', /Distribution of Amount/],
  ['chart', 'Plot the relation between occupancy and electricity.', /Occupancy/],
];

test.skipIf(!hasModels('embedding', 'llm'))(
  'understands questions about tables',
  { timeout: 300_000 },
  async () => {
    const texts = Object.fromEntries(
      Object.entries(tables).map(([name, { columns, rows }]) => [
        name,
        [columns.map((column) => column.name), ...rows].map((row) => row.join(' | ')).join('\n'),
      ]),
    );
    const set = await setUpRealLibrary(texts, ['embedding', 'llm']);
    const { tables: dataTables, addTable } = setUpTables(set);
    for (const [name, { columns, rows }] of Object.entries(tables)) {
      addTable(columns, rows, { name, documentId: set.documentIds[name] ?? 0 });
    }
    const requests: string[] = [];
    const questions = new TableQuestions({
      tables: dataTables,
      runtime: {
        generate: async (request, options) => {
          const result = await set.provider.generate(request, options);
          requests.push(result.text);
          return result;
        },
      },
    });

    const only = process.env['DOCUMIND_TEST_QUESTION'] ?? '';
    const lines: string[] = [];
    const failures: string[] = [];
    for (const [kind, question, expected] of cases.filter(([, text]) => text.includes(only))) {
      const start = performance.now();
      const use = { priority: 'interactive' } as const;
      const { results } = await set.search.run(
        { query: question, filter: {}, limit: 40, mode: 'hybrid' },
        use,
      );
      const answer = await questions.answer(question, kind, undefined, results, use);
      const isRight = expected ? expected.test(answer?.text ?? '') : answer === undefined;
      if (!isRight) failures.push(question);
      const time = ((performance.now() - start) / 1000).toFixed(1);
      lines.push(
        `${isRight ? 'right' : 'WRONG'} ${time} s ${question}\n  ${requests.at(-1)}\n  ${answer?.text.replaceAll('\n\n', ' ') ?? 'no answer'}`,
      );
    }
    const file = process.env['DOCUMIND_TEST_LOG'];
    if (file) writeFileSync(file, lines.join('\n'));
    // A small model makes mistakes, but most answers must be right.
    expect(failures.length, failures.join('\n')).toBeLessThanOrEqual(2);
  },
);
