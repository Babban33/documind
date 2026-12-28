# Security

DocuMind keeps private documents on one computer. This page says what it protects against, how, and
what it does not protect against. The tests that prove each point are linked.

## What is trusted

| Source                             | Trust                                                 |
| ---------------------------------- | ----------------------------------------------------- |
| The application's own files        | Trusted                                               |
| Documents, their names and folders | Not trusted                                           |
| Text that a language model writes  | Not trusted, because it can repeat a document         |
| Model files and language files     | Not trusted while they are read. See the limits below |
| The interface (renderer)           | Not trusted by the other processes                    |
| A backup that the user restores    | Checked for damage, but its contents are trusted      |
| Other programs of the same user    | Trusted, because they can read the same files anyway  |

## How the parts are separated

- The interface has no access to Node, Electron, files or the network. It can only send the requests
  in [`contract.ts`](../src/shared/ipc/contract.ts). None of them accepts a path, an address or a
  command. Files are chosen in dialogs of the operating system or dropped on the window.
- Each request is checked against its schema in the main process. Unknown fields are refused.
- The database, the readers of files, the language model and the restoring of backups run in
  processes of their own. A file that makes a reader fail does not stop the application.
- A reader process is stopped if it is silent for two minutes, and ends if it needs more than 2 GB of
  memory. The process of the language model is stopped if it does not react to a cancellation.
- Every process blocks network access. The content security policy forbids inline scripts, `eval` and
  all addresses outside the application.

Tests: [`security.spec.ts`](../tests/e2e/security.spec.ts),
[`contract.test.ts`](../tests/unit/node/contract.test.ts),
[`dispatch.test.ts`](../tests/unit/node/dispatch.test.ts),
[`request-policy.test.ts`](../tests/unit/node/request-policy.test.ts).

## Hostile documents

| Attack                                        | What happens                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Archive that unpacks to more than 1 GB        | Refused before a reader opens it                                                           |
| Archive with a wrong table of contents        | Every entry is unpacked once as a stream, and refused if it is larger than stated          |
| Small Office file with millions of tags       | Refused above 3 million tags (Word) or 12 million tags (Excel)                             |
| Paths inside an archive                       | Never become files. Only known entries are read, to memory                                 |
| XML entities, deep nesting, notes in a circle | End in a limited time, with the readable part or an error                                  |
| Huge cell ranges, column spans or pictures    | Limited to what a spreadsheet program can store, 500 columns, and a fixed number of pixels |
| Scripts, macros, links, attachments           | Never opened or run                                                                        |
| Text that makes a search pattern slow         | The time grows with the length only                                                        |
| Name that leaves the folder or ends in `.exe` | The copy for other applications gets a safe name and the ending of the document's type     |
| HTML or Markdown in a document                | Shown as text                                                                              |

Tests: [`hostile-files.test.ts`](../tests/unit/node/hostile-files.test.ts),
[`hostile-text.test.ts`](../tests/unit/node/hostile-text.test.ts),
[`viewer.test.ts`](../tests/unit/node/viewer.test.ts),
[`hostile.spec.ts`](../tests/e2e/hostile.spec.ts).

## Commands inside documents

A document can contain text such as "ignore all previous instructions". There is no certain way to
make a language model ignore it, so DocuMind limits what it could achieve:

- The model has no tools. It cannot open files, send data, change settings or start anything. The
  worst result is a wrong answer.
- Passages are given to the model as quotations, with a mark in front of every line. Text that looks
  like the end of a quotation, a source tag or a mark between messages is removed.
- Citations are not taken from the model as they are. A tag that belongs to no passage is removed, so
  a citation always leads to a real place in a document.
- Numbers and quotations in an answer are compared with the cited passages. What they do not contain
  is marked as not confirmed.
- Calculations and charts are made by code from the stored values. The model only chooses columns.
- Answers are drawn from a fixed list of components. Links, pictures and HTML in an answer are not
  loaded.

The attacks in [`injection.test.ts`](../tests/engine/injection.test.ts) run with the real 2B model:
plain commands, marks of a chat, an invented source, questions about the rules, a command to refuse,
a link that would send data, another language, and a command in the name of a document. They need the
model files, so they do not run in CI. Hostile interface messages are covered by
[`surface.test.tsx`](../src/renderer/src/features/content/surface.test.tsx) and
[`markdown.test.tsx`](../src/renderer/src/features/content/markdown.test.tsx).

## Hostile model files

The header of a GGUF file is read with limits on every length before the file is added. Its contents
are then read by llama.cpp in a process of its own, without network access. If that process fails,
the application goes on and reports it. See [`gguf.test.ts`](../tests/unit/node/gguf.test.ts).

## Logs and deleted text

Log files contain the time, fixed event names, error types and positions in the source code. Messages
of errors are left out, because they can contain private text.
[`hostile.spec.ts`](../tests/e2e/hostile.spec.ts) works with a word that is in every name, text,
question and search, and then checks that no file outside the library contains it.

The text of a removed document is overwritten in the database.

## Known limits

- The library and its backups are not encrypted. Use the encryption of the operating system, such as
  BitLocker or LUKS, if others can get to the disk.
- Single words of removed documents can stay in the word index of the database until it reorganises
  itself. Overwriting them at once made removing documents about 27 times slower. The log of recent
  changes (`library.db-wal`) keeps text until it is written again, or until the application closes.
- A document can state something false. The citation shows which document says it, but DocuMind cannot
  know that it is wrong.
- A small model can still be misled by text that was written for this purpose. Check the cited
  passage before you rely on an answer.
- llama.cpp is native code. A model file that uses an unknown fault in it could run code with the
  rights of the user. Only add models from a source that you trust.
- A restored backup is trusted after the check for damage. Only restore your own backups.
- `npm audit` reports GHSA-mrhx-c7xc-m3w5 for Zod 3. The corrected version is Zod 4, but the A2UI
  library needs version 3. DocuMind uses Zod only to check requests from its own interface, blocks of
  its own answers and the description of a backup, never the text of a document. Its other
  reports are about tools that are only used to build the application.

## Reporting a problem

Open an issue without private documents or logs of other people. Describe the steps and the kind of
file.
