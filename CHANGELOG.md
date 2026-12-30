# Release notes

## 0.1.0

The first version, for 64-bit Windows and Linux.

- **Import** PDF, Word, Excel, CSV, text, Markdown and picture files, one by one or as folders with
  everything inside. Changed files are found on request, when folders are watched, or at the start, and
  only what changed is processed again.
- **Text recognition** for pictures and scanned pages, with English included.
- **Search** by words, by meaning, or both, and open the result at its exact place.
- **Ask questions** about all or some documents. Every answer shows its sources, and marks what they do
  not confirm.
- **Summaries** of documents, folders, the whole library, and of what changed in a new version.
- **Tables and charts** from the data in documents. Code calculates every number.
- **Compare** documents, and find topics, similar documents, shared text, names, amounts and dates.
- **Local models** in the GGUF format, chosen to fit the memory of the computer.
- **Backup and restore** of the whole library.
- Everything works without a network. DocuMind has no accounts, no telemetry and no automatic updates.

Read the [known limitations](docs/limitations.md). The installers are not signed, so Windows
[shows a warning](docs/packaging.md#the-windows-warning).
