# Known limitations

## Documents

- Formulas are not calculated, macros are not run, and text inside charts of Office files is
  not read.
- Tables in scanned pages are not found. Tables in PDF files must be confirmed first.
- Text recognition includes English. Handwriting is not recognised.
- There is no model that describes pictures. Only text in them is used.
- A number with one separator and three digits, such as `1.250` or `1,250`, is read as a thousand.
- Files with a password must be saved without it first.

## Answers

- Small models make mistakes, also with the right passages. The check compares numbers, currencies and
  quotations with the source. It cannot judge whether a sentence describes the source correctly.
- A wrong number is not marked if the same number appears elsewhere in the cited passage.
- Questions about a whole library use passages of at most 8 documents, and say so.
- Which questions need a table is recognised best in English.

## Analysis

- Similar documents and topics are found by words, so not across languages.
- Only the first 200,000 words of a document are compared, and only with the 50 most similar documents.

## Computer

- Only 64-bit x86 with Windows or Linux. macOS is not supported.
- Graphics cards with their own memory were not tested. CUDA is not included; such cards use Vulkan.
- On Linux, the AMX instructions of some Xeon processors are not used, because the engine for them
  crashes. The packages leave it out. When you start the application from its source on such a
  computer, delete `libggml-cpu-sapphirerapids.so` below `node_modules/@node-llama-cpp`.
- With more than about 300,000 passages, search by meaning becomes slower than half a second.
- The installers are not signed ([packaging](packaging.md#the-windows-warning)).
- The library and its backups are not encrypted. More limits of the protection are in
  [Security](security.md#known-limits).

## Ideas for later

- An index for much larger libraries, and vectors in a smaller format.
- A model for pictures, and tables from scanned pages.
- Signed installers.
- A fine check of whether a statement follows from its source, with the reranker or another small model.
