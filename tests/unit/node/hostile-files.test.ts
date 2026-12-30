import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateRawSync, deflateSync } from 'node:zlib';
import JSZip from 'jszip';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { readGgufHeader } from '../../../src/ai/gguf';
import { checkArchive } from '../../../src/parser/archive';
import { extractDocx } from '../../../src/parser/docx';
import { extractImage } from '../../../src/parser/image';
import { drawPdfPage, extractPdf, openPdf } from '../../../src/parser/pdf';
import { extractWorkbook } from '../../../src/parser/sheet';
import { buildDocx, cell, paragraph, word } from './docx-builder';
import { extractWith } from './extract';
import { buildGguf } from './gguf-builder';
import { temporaryFolder } from './temporary-folder';

/*
 * Each file tries to use up the memory or the time of its reader, or to reach something outside of
 * itself. In the application, a separate process with a time limit also contains what is not
 * refused here.
 */

let started = 0;
beforeEach(() => void (started = performance.now()));
// Much more than any of these files needs, but far less than one that grows without a limit.
afterEach(() => expect(performance.now() - started).toBeLessThan(10_000));

const texts = async (...input: Parameters<typeof extractWith>) =>
  (await extractWith(...input)).segments.map(({ text }) => text).join('\n');

const damaged = { code: 'FILE_DAMAGED' };

/** An archive with one file, whose table of contents can give any size. */
function archiveWith(name: string, content: Buffer, claimedSize: number): Buffer {
  const packed = deflateRawSync(content);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(claimedSize, 22);
  local.writeUInt16LE(name.length, 26);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt32LE(packed.length, 20);
  entry.writeUInt32LE(claimedSize, 24);
  entry.writeUInt16LE(name.length, 28);
  const start = local.length + name.length + packed.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(entry.length + name.length, 12);
  end.writeUInt32LE(start, 16);
  return Buffer.concat([local, Buffer.from(name), packed, entry, Buffer.from(name), end]);
}

test('refuses an archive that hides how large its content is', async () => {
  // 200 MB in less than 1 MB, of which the table of contents mentions 1,000 bytes.
  const bomb = archiveWith('word/document.xml', Buffer.alloc(200 * 1024 ** 2, 'a'), 1000);
  expect(bomb.length).toBeLessThan(1024 ** 2);
  const path = join(temporaryFolder(), 'bomb.docx');
  await writeFile(path, bomb);
  await expect(checkArchive(path, Infinity)).rejects.toMatchObject(damaged);
  await expect(extractWith(extractDocx, bomb)).rejects.toMatchObject(damaged);
  await expect(extractWith(extractWorkbook, bomb)).rejects.toMatchObject(damaged);
});

test.each([
  ['docx', extractDocx, 'word/document.xml', '<w:p/>', 3_000_001],
  ['xlsx', extractWorkbook, 'xl/worksheets/sheet1.xml', '<c/>', 12_000_001],
] as const)(
  'refuses a small %s file with too many tags',
  async (_type, extract, name, tag, count) => {
    // Their objects would need several gigabytes of memory.
    const content = Buffer.from(tag.repeat(count));
    const bomb = archiveWith(name, content, content.length);
    expect(bomb.length).toBeLessThan(200 * 1024);
    await expect(extractWith(extract, bomb)).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
  },
);

test('refuses an archive whose content cannot be unpacked', async () => {
  const content = archiveWith('word/document.xml', Buffer.from('<a/>'), 4);
  content.fill(0xff, 30 + 'word/document.xml'.length, 34 + 'word/document.xml'.length);
  await expect(extractWith(extractDocx, content)).rejects.toMatchObject(damaged);
});

test('names inside an archive never become files', async () => {
  const content = await buildDocx(paragraph('text'), {
    '../../outside.txt': 'escaped',
    'C:\\Windows\\outside.txt': 'escaped',
  });
  expect(await texts(extractDocx, content)).toBe('text');
});

/** Files that must be read to an end. What is left of their text does not matter. */
async function endsSafely(...input: Parameters<typeof extractWith>): Promise<string> {
  return texts(...input).catch((error: unknown) => {
    // The process that reads documents reports every other failure as a damaged file.
    if (error instanceof RangeError) return 'refused';
    expect(error).toMatchObject(damaged);
    return 'refused';
  });
}

test('XML entities do not multiply', async () => {
  const levels = Array.from(
    { length: 12 },
    (_, level) => `<!ENTITY e${level + 1} "${`&e${level};`.repeat(20)}">`,
  );
  const document = `<!DOCTYPE d [<!ENTITY e0 "laugh"><!ENTITY file SYSTEM "file:///C:/Windows/win.ini">${levels.join('')}]><w:document ${word}><w:body><w:p><w:r><w:t>&e12;&file;</w:t></w:r></w:p></w:body></w:document>`;
  const content = await buildDocx('', { 'word/document.xml': document });
  const text = await endsSafely(extractDocx, content);
  expect(text.length).toBeLessThan(1000);
  expect(text).not.toContain('fonts');
});

test('extremely nested content comes to an end', async () => {
  const depth = 20_000;
  const table = '<w:tbl><w:tr><w:tc>';
  const content = await buildDocx(
    `${table.repeat(depth)}${paragraph('deep')}${'</w:tc></w:tr></w:tbl>'.repeat(depth)}`,
  );
  await endsSafely(extractDocx, content);
});

test('cells, lists and notes of a Word file cannot ask for endless work', async () => {
  const wide = `<w:tc><w:tcPr><w:gridSpan w:val="2000000000"/></w:tcPr>${paragraph('wide')}</w:tc>`;
  const level = '<w:numPr><w:ilvl w:val="999999999"/><w:numId w:val="1"/></w:numPr>';
  const reference = '<w:p><w:r><w:footnoteReference w:id="1"/></w:r></w:p>';
  const content = await buildDocx(
    `<w:tbl><w:tr>${wide}${cell('b')}</w:tr><w:tr>${cell('1')}${cell('2')}</w:tr></w:tbl>${paragraph('item', level)}${reference}`,
    {
      // The note refers to itself.
      'word/footnotes.xml': `<w:footnotes ${word}><w:footnote w:id="1">${paragraph('note')}${reference}</w:footnote></w:footnotes>`,
    },
  );
  const text = await texts(extractDocx, content);
  expect(text).toContain('wide | b');
  expect(text).toContain('item');
  expect(text).toContain('[1] note [1]');
  expect(text.length).toBeLessThan(1000);
});

/** A workbook whose only sheet is given as XML. */
async function sheetWith(content: string): Promise<Buffer> {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const types = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${types}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${types}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  );
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${main}" xmlns:r="${types}"><sheets><sheet name="Data" sheetId="1" r:id="r1"/></sheets></workbook>`,
  );
  zip.file('xl/worksheets/sheet1.xml', `<worksheet xmlns="${main}">${content}</worksheet>`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const sheetCell = (address: string, text: string) =>
  `<c r="${address}" t="inlineStr"><is><t>${text}</t></is></c>`;
const formula = '<c r="B1" t="str"><f>WEBSERVICE("https://example.com")</f><v>stored</v></c>';

test.each([
  [
    'a merged area that covers the whole sheet',
    `<dimension ref="A1:XFD1048576"/><sheetData><row r="1">${sheetCell('A1', 'first')}</row><row r="1048576">${sheetCell('XFD1048576', 'last')}</row></sheetData><mergeCells>${'<mergeCell ref="A1:XFD1048576"/>'.repeat(1000)}</mergeCells>`,
  ],
  [
    'a row that no spreadsheet program has',
    `<sheetData><row r="1">${sheetCell('A1', 'first')}</row><row r="4000000000">${sheetCell('A4000000000', 'last')}</row></sheetData>`,
  ],
  [
    'a column that no spreadsheet program has',
    `<sheetData><row r="1">${sheetCell('A1', 'first')}${sheetCell('ZZZZZZZ1', 'last')}</row></sheetData>`,
  ],
  [
    'a formula that loads something',
    `<sheetData><row r="1">${sheetCell('A1', 'first')}${formula}</row></sheetData>`,
  ],
])('reads a workbook with %s', async (_name, content) => {
  const text = await endsSafely(extractWorkbook, await sheetWith(content));
  expect(text === 'refused' || text.includes('first')).toBe(true);
  expect(text).not.toContain('WEBSERVICE');
});

/** Writes a PDF from its objects, without a table of their positions. */
const pdfOf = (...objects: (string | Buffer)[]) =>
  Buffer.concat([
    Buffer.from('%PDF-1.7\n'),
    ...objects.flatMap((content, index) => [
      Buffer.from(`${index + 1} 0 obj\n`),
      Buffer.isBuffer(content) ? content : Buffer.from(content, 'latin1'),
      Buffer.from('\nendobj\n'),
    ]),
    Buffer.from(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n%%EOF`),
  ]);
const streamOf = (dictionary: string, content: Buffer | string) =>
  Buffer.concat([
    Buffer.from(`<< ${dictionary} /Length ${content.length} >>\nstream\n`),
    Buffer.from(content),
    Buffer.from('\nendstream'),
  ]);
const catalog = '<< /Type /Catalog /Pages 2 0 R >>';
const font = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
const page = (extra: string) =>
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R ${extra} >>`;
const hello = 'BT /F1 12 Tf 50 700 Td (Hello reader) Tj ET';

test.each([
  [
    'actions, scripts and attached programs',
    pdfOf(
      '<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /Launch /F (calc.exe) >> /AA << /O << /S /JavaScript /JS (app.alert\\(1\\)) >> >> /Names << /EmbeddedFiles << /Names [(a.exe) << /EF << /F 5 0 R >> /F (a.exe) >>] >> >> >>',
      '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      page('/Resources << /Font << /F1 5 0 R >> >>'),
      streamOf('', hello),
      font,
    ),
    'Hello reader',
  ],
  [
    'a form that draws itself',
    pdfOf(
      catalog,
      '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      page('/Resources << /Font << /F1 5 0 R >> /XObject << /X 6 0 R >> >>'),
      streamOf('', `${hello} /X Do`),
      font,
      streamOf(
        '/Type /XObject /Subtype /Form /BBox [0 0 600 800] /Resources << /XObject << /X 6 0 R >> >>',
        '/X Do /X Do',
      ),
    ),
    'Hello reader',
  ],
  [
    'pages that contain themselves',
    pdfOf(catalog, '<< /Type /Pages /Count 4 /Kids [2 0 R 2 0 R] >>'),
    undefined,
  ],
  [
    'an extreme number of pages',
    pdfOf(catalog, '<< /Type /Pages /Count 2000000000 /Kids [3 0 R] >>', page('')),
    undefined,
  ],
  [
    'a page without a size',
    pdfOf(
      catalog,
      '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 0 0] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      streamOf('', hello),
      font,
    ),
    'Hello reader',
  ],
  [
    'an extremely large page',
    pdfOf(
      catalog,
      '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1e12 1e12] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      streamOf('', hello),
      font,
    ),
    'Hello reader',
  ],
  [
    'a picture that would fill the memory',
    pdfOf(
      catalog,
      '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      page('/Resources << /Font << /F1 5 0 R >> /XObject << /X 6 0 R >> >>'),
      streamOf('', `${hello} q 600 0 0 800 0 0 cm /X Do Q`),
      font,
      streamOf(
        '/Type /XObject /Subtype /Image /Width 60000 /Height 60000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode',
        deflateSync(Buffer.alloc(1000)),
      ),
    ),
    'Hello reader',
  ],
  [
    'content that is far larger than the file',
    pdfOf(
      catalog,
      '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      page('/Resources << /Font << /F1 5 0 R >> >>'),
      streamOf(
        '/Filter [/FlateDecode /FlateDecode]',
        deflateSync(deflateSync(Buffer.concat([Buffer.from(hello), Buffer.alloc(5e7, ' ')]))),
      ),
      font,
    ),
    'Hello reader',
  ],
])('reads and draws a PDF with %s', async (_name, content, expected) => {
  const outcome = await texts(extractPdf, content).catch((error: unknown) => {
    expect(error).toMatchObject({
      code: expect.stringMatching(/^(FILE_DAMAGED|TOO_MANY_PAGES)$/) as string,
    });
    return undefined;
  });
  expect(outcome?.trim() || undefined).toBe(expected);
  if (expected === undefined) return;

  const path = join(temporaryFolder(), 'file.pdf');
  await writeFile(path, content);
  const document = await openPdf(path);
  const canvas = await drawPdfPage(document, 1, 800);
  expect(canvas.width * canvas.height).toBeLessThanOrEqual(16_000_000);
  await document.loadingTask.destroy();
});

test('refuses a picture that would fill the memory', async () => {
  const header = Buffer.alloc(33);
  header.write('\x89PNG\r\n\x1a\n', 0, 'latin1');
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12, 'latin1');
  header.writeUInt32BE(65_000, 16);
  header.writeUInt32BE(65_000, 20);
  await expect(extractWith(extractImage, header)).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
});

test('a changed model file is refused or read, but nothing else happens', async () => {
  const original = buildGguf({
    metadata: {
      'general.architecture': 'llama',
      'llama.context_length': 1024,
      'tokenizer.chat_template': '{% for i in range(1000000000) %}x{% endfor %}',
      'tokenizer.ggml.tokens': ['a', 'b', 'c'],
    },
  });
  const path = join(temporaryFolder(), 'model.gguf');
  // A simple generator, so that a failure can be repeated.
  let seed = 1;
  const next = (limit: number) => (seed = (seed * 48_271) % 2_147_483_647) % limit;
  for (let round = 0; round < 500; round += 1) {
    const changed = Buffer.from(original);
    for (let count = 0; count <= next(4); count += 1) changed[next(changed.length)] = next(256);
    await writeFile(path, changed);
    await readGgufHeader(path).catch((error: unknown) =>
      expect(error, `round ${round}`).toMatchObject({
        code: expect.stringMatching(/^MODEL_(INVALID|UNSUPPORTED)$/) as string,
      }),
    );
  }
});
