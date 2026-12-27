import JSZip from 'jszip';
import { expect, test } from 'vitest';
import { extractDocx } from '../../../src/parser/docx';
import { extractWith } from './extract';

const word = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const run = (text: string) => `<w:r><w:t xml:space="preserve">${escape(text)}</w:t></w:r>`;
const paragraph = (text: string, properties = '') =>
  `<w:p><w:pPr>${properties}</w:pPr>${run(text)}</w:p>`;
const heading = (level: number, text: string) =>
  paragraph(text, `<w:pStyle w:val="Berschrift${level}"/>`);
const cell = (text: string) => `<w:tc>${paragraph(text)}</w:tc>`;

/** Builds a Word file. Style names are English in every language, but style ids are not. */
async function buildDocx(body: string, extra: Record<string, string | Buffer> = {}) {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    </Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="r1" Type="${relationships}/officeDocument" Target="word/document.xml"/>
    </Relationships>`,
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="s1" Type="${relationships}/styles" Target="styles.xml"/>
      <Relationship Id="n1" Type="${relationships}/numbering" Target="numbering.xml"/>
      <Relationship Id="f1" Type="${relationships}/footnotes" Target="footnotes.xml"/>
      <Relationship Id="x1" Type="${relationships}/image" Target="file:///C:/Windows/win.ini" TargetMode="External"/>
    </Relationships>`,
  );
  const styles = [1, 2, 3].map(
    (level) =>
      `<w:style w:type="paragraph" w:styleId="Berschrift${level}"><w:name w:val="heading ${level}"/></w:style>`,
  );
  zip.file('word/styles.xml', `<w:styles ${word}>${styles.join('')}</w:styles>`);
  zip.file(
    'word/numbering.xml',
    `<w:numbering ${word}><w:abstractNum w:abstractNumId="0">
      <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl>
    </w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
  );
  zip.file(
    'word/footnotes.xml',
    `<w:footnotes ${word}><w:footnote w:id="1">${paragraph('Audited figures.')}</w:footnote></w:footnotes>`,
  );
  zip.file(
    'word/document.xml',
    `<w:document ${word} xmlns:r="${relationships}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:body>${body}</w:body></w:document>`,
  );
  for (const [name, content] of Object.entries(extra)) zip.file(name, content);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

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
