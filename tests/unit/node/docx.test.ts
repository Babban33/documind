import JSZip from 'jszip';
import { expect, test } from 'vitest';
import { extractDocx } from '../../../src/parser/docx';
import { buildDocx, cell, heading, paragraph, run } from './docx-builder';
import { extractWith } from './extract';

const list = (level: number) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr>`;

test('keeps headings, paragraphs, lists, tables and notes', async () => {
  const content = await buildDocx(
    [
      heading(1, 'Jahresbericht'),
      paragraph('Umsatz stieg um 12 %.'),
      paragraph(''),
      heading(2, 'Kosten'),
      paragraph('Miete', list(0)),
      paragraph('Büro', list(1)),
      `<w:tbl><w:tr>${cell('Jahr')}${cell('Betrag')}</w:tr><w:tr>${cell('2025')}${cell('10')}</w:tr></w:tbl>`,
      heading(1, '結論'),
      `<w:p>${run('良い年でした。')}<w:r><w:footnoteReference w:id="1"/></w:r></w:p>`,
    ].join(''),
  );
  const { segments, result } = await extractWith(extractDocx, content);
  const location = (paragraphNumber: number, ...headings: string[]) => ({
    kind: 'section',
    headings,
    paragraph: paragraphNumber,
  });
  expect(segments).toEqual([
    { text: 'Jahresbericht\nUmsatz stieg um 12 %.', location: location(1, 'Jahresbericht') },
    {
      text: 'Kosten\n- Miete\n  - Büro\nJahr | Betrag\n2025 | 10',
      location: location(3, 'Jahresbericht', 'Kosten'),
    },
    { text: '結論\n良い年でした。[1]', location: location(8, '結論') },
    { text: 'Notes\n[1] Audited figures.', location: location(10, 'Notes') },
  ]);
  expect(result.unitCount).toBeNull();
});

test('ignores macros, scripts and links to other files', async () => {
  const linkedPicture = `<w:p><w:r><w:drawing><a:blip r:link="x1"/></w:drawing></w:r></w:p>`;
  const content = await buildDocx(`${paragraph('<script>alert(1)</script>')}${linkedPicture}`, {
    'word/vbaProject.bin': Buffer.from('macro'),
    'word/embeddings/tool.exe': Buffer.from('MZ'),
  });
  const { segments } = await extractWith(extractDocx, content);
  expect(segments.map(({ text }) => text)).toEqual(['<script>alert(1)</script>']);
});

test('refuses archives that are damaged, not documents or far too large', async () => {
  const whole = await buildDocx(paragraph('text'));
  await expect(extractWith(extractDocx, whole.subarray(0, 300))).rejects.toMatchObject({
    code: 'FILE_DAMAGED',
  });

  const other = new JSZip().file('readme.txt', 'hello');
  await expect(
    extractWith(extractDocx, await other.generateAsync({ type: 'nodebuffer' })),
  ).rejects.toMatchObject({ code: 'CONTENT_MISMATCH' });

  // Change only the size in the table of contents, instead of building a file of 4 GB.
  const bomb = Buffer.from(whole);
  const entry = bomb.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  bomb.writeUInt32LE(0xf0000000, entry + 24);
  await expect(extractWith(extractDocx, bomb)).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
});

test('finds tables, also with merged cells', async () => {
  const row = (...cells: string[]) => `<w:tr>${cells.join('')}</w:tr>`;
  const merged = (content: string, properties: string) =>
    `<w:tc><w:tcPr>${properties}</w:tcPr>${paragraph(content)}</w:tc>`;
  const content = await buildDocx(
    [
      heading(1, 'Costs'),
      paragraph('Costs for each region:'),
      `<w:tbl>${[
        row(cell('Region'), cell('Item'), cell('2024'), cell('2025')),
        row(
          merged('North', '<w:vMerge w:val="restart"/>'),
          cell('Rent'),
          cell('1.200,50 €'),
          cell('-'),
        ),
        row(merged('', '<w:vMerge/>'), cell('Energy'), cell('(80,00)'), cell('95,25')),
        row(merged('Total', '<w:gridSpan w:val="2"/>'), cell('1.120,50'), cell('95,25')),
      ].join('')}</w:tbl>`,
      `<w:tbl>${row(cell('Only a box with text'))}</w:tbl>`,
    ].join(''),
  );
  const { parts } = await extractWith(extractDocx, content);
  expect(parts.flatMap(({ table }) => table ?? [])).toEqual([
    {
      name: 'Costs for each region',
      location: { kind: 'section', headings: ['Costs'], paragraph: 3 },
      confirmed: true,
      columns: [
        { name: 'Region', type: 'text' },
        { name: 'Item', type: 'text' },
        { name: '2024', type: 'number', unit: '€' },
        { name: '2025', type: 'number' },
      ],
    },
  ]);
  expect(parts.flatMap(({ rows = [] }) => rows)).toEqual([
    {
      sourceRow: 4,
      excerpt: 'North | Rent | 1.200,50 € | -',
      cells: ['North', 'Rent', 1200.5, '-'],
    },
    { sourceRow: 5, excerpt: 'Energy | (80,00) | 95,25', cells: ['North', 'Energy', -80, 95.25] },
    { sourceRow: 6, excerpt: 'Total | 1.120,50 | 95,25', cells: ['Total', null, 1120.5, 95.25] },
  ]);
});
