interface PdfText {
  x: number;
  y: number;
  text: string;
  size?: number;
}

export interface PdfPageContent {
  texts?: PdfText[];
  /** Fills the page with a small picture, like a scan. */
  image?: boolean;
  /** Fills the page with a JPEG picture. */
  scan?: { content: Buffer; width: number; height: number };
  rotate?: number;
}

const escape = (text: string) => text.replace(/[\\()]/g, '\\$&');

/** Writes a small PDF by hand, so that tests know exactly what is on each page. */
export function buildPdf(pages: PdfPageContent[], { encrypted = false } = {}): Buffer {
  const objects: string[] = [];
  const add = (content: string) => objects.push(content);
  const stream = (dictionary: string, content: string) =>
    `<< ${dictionary} /Length ${content.length} >>\nstream\n${content}\nendstream`;

  add('<< /Type /Catalog /Pages 2 0 R >>');
  const pageNumbers = pages.map((_, index) => 5 + index * 3);
  add(
    `<< /Type /Pages /Count ${pages.length} /Kids [${pageNumbers.map((n) => `${n} 0 R`).join(' ')}] >>`,
  );
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add(
    stream(
      '/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8',
      'x',
    ),
  );
  for (const [index, { texts = [], image, scan, rotate = 0 }] of pages.entries()) {
    const content = [
      ...(image ? ['q 600 0 0 800 0 0 cm /Im1 Do Q'] : []),
      ...(scan ? ['q 600 0 0 800 0 0 cm /Im2 Do Q'] : []),
      ...texts.map(
        ({ x, y, text, size = 12 }) => `BT /F1 ${size} Tf ${x} ${y} Td (${escape(text)}) Tj ET`,
      ),
    ].join('\n');
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Rotate ${rotate} ` +
        `/Contents ${6 + index * 3} 0 R ` +
        `/Resources << /Font << /F1 3 0 R >> /XObject << /Im1 4 0 R /Im2 ${7 + index * 3} 0 R >> >> >>`,
    );
    add(stream('', content));
    add(
      scan
        ? stream(
            `/Type /XObject /Subtype /Image /Width ${scan.width} /Height ${scan.height} ` +
              '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',
            scan.content.toString('latin1'),
          )
        : 'null',
    );
  }

  let file = '%PDF-1.7\n';
  const offsets = objects.map((content, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${content}\nendobj\n`;
    return offset;
  });
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  file += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  // No password matches these values, so a reader always asks for one.
  const zeros = '00'.repeat(32);
  const encryption = encrypted
    ? `/Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${zeros}> /U <${zeros}> >> /ID [<00> <00>]`
    : '';
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${encryption} >>\n`;
  return Buffer.from(`${file}startxref\n${start}\n%%EOF`, 'latin1');
}
