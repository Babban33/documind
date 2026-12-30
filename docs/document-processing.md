# Document processing

| Type                 | Reader                                | Place that a citation shows | Largest file          |
| -------------------- | ------------------------------------- | --------------------------- | --------------------- |
| PDF                  | pdf.js                                | Page, and area on the page  | 500 MB, 5,000 pages   |
| DOCX                 | mammoth                               | Headings and paragraph      | 100 MB                |
| XLSX, XLS            | SheetJS                               | Sheet and cells             | 100 MB                |
| CSV                  | Papa Parse                            | Cells                       | 100 MB                |
| TXT, Markdown        | Own reader, chardet for old encodings | Lines, and headings         | 50 MB                 |
| PNG, JPG, JPEG, WEBP | Tesseract                             | Area in the picture         | 50 MB, 100 megapixels |

Further limits against hostile files are in [Security](security.md).

## Text recognition

- A PDF page with fewer than 16 characters is treated as scanned. The digital text of the other pages
  can already be searched while pages are recognised.
- Tesseract runs as WebAssembly in its own process, with English included. Other languages are added in
  Settings as `.traineddata` files, from any drive.
- Pictures are turned upright and scaled first. The certainty of every word is stored. The document and
  each citation show a warning when it is low.
- A picture that was recognised before with the same languages is not read again.

## Tables

- In spreadsheets and CSV files, code finds each table on a sheet, its column names, and the type and
  unit of every column. Formulas are not calculated. DocuMind uses the values that the spreadsheet
  program stored.
- Tables in Word and Markdown files are used in the same way.
- Tables in PDF files are found from the position of the words. That can be wrong, so a person has to
  confirm such a table before answers and charts use it.
- Tables in scanned pages are not found.

## Passages

Search and citations use passages of about 400 tokens. A passage never joins text of two pages, sections
or sheets, so its place is always exact. Neighbours repeat about 60 tokens. Rows of a table stay together
with their column names. The size is estimated without a model, so a new model does not change passages.
