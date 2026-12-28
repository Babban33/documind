import JSZip from 'jszip';

export const word = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
export const run = (text: string) => `<w:r><w:t xml:space="preserve">${escape(text)}</w:t></w:r>`;
export const paragraph = (text: string, properties = '') =>
  `<w:p><w:pPr>${properties}</w:pPr>${run(text)}</w:p>`;
export const heading = (level: number, text: string) =>
  paragraph(text, `<w:pStyle w:val="Berschrift${level}"/>`);
export const cell = (text: string) => `<w:tc>${paragraph(text)}</w:tc>`;

/** Builds a Word file. Style names are English in every language, but style ids are not. */
export async function buildDocx(body: string, extra: Record<string, string | Buffer> = {}) {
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
