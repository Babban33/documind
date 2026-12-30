# Architecture

DocuMind is an Electron application. Everything runs on the user's computer: reading documents, text
recognition, search, vectors, the language model and the database. Nothing uses a network.

## Processes

```mermaid
flowchart LR
  ui["Interface<br/>src/renderer"] <-->|checked requests| main["Main process<br/>src/main"]
  main <--> core["Core<br/>src/core"]
  core <--> parsers["Readers 1 to 4<br/>src/parser"]
  core <--> viewer["Viewer<br/>src/parser"]
  core <--> recogniser["Text recognition<br/>src/parser"]
  core <--> ai["AI engine<br/>src/ai"]
  main <--> restorer["Restorer<br/>src/core/restorer.ts"]
  core --- db[("library.db<br/>originals")]
```

| Process          | Task                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Interface        | Shows everything, in a sandbox without Node. Stores nothing                                                            |
| Main             | Opens the window and system dialogs, checks requests, starts the other processes, restarts the core after a crash      |
| Core             | The only process that opens the database. Import, jobs, search, answers, summaries, analysis, backups                  |
| Readers          | Turn files into text and tables. Started when needed, one for each document that is read at the same time              |
| Viewer           | Draws pages and reads cells for the screen, so that background work does not delay it                                  |
| Text recognition | Reads pictures and scanned pages with Tesseract                                                                        |
| AI engine        | Runs models with llama.cpp                                                                                             |
| Restorer         | Exists only while a backup is checked or restored, because the core may not be able to open its library at that moment |

Files from outside and native code can crash. In a process of its own, that ends one task and not the
application. [Decision 1](decisions/0001-inference-in-a-utility-process.md) explains this for the AI
engine.

## Messages between processes

**Interface to main.** [`contract.ts`](../src/shared/ipc/contract.ts) lists every request with a Zod
schema for its input and a type for its output. The preload script exposes three functions: `request`,
`importDropped` and `onEvent`. The main process checks the sender and the input
([`dispatch.ts`](../src/main/ipc/dispatch.ts)). No request accepts a path. A failure is returned as a
code with a message that says what to do ([`errors.ts`](../src/shared/errors.ts)).

**Between background processes.** `RpcPeer` in [`rpc.ts`](../src/node-shared/rpc.ts) sends typed calls
over message ports, with cancellation and intermediate results. A sender waits when the receiver is
slower. The types are in [`services.ts`](../src/node-shared/services.ts).

**Changes.** The core sends events such as `library.changed`. The interface then reads again what it
shows, through TanStack Query.

To add a request: add it to `contract.ts`, then handle it in `src/core/index.ts`. Only requests that
need a window or a dialog are handled in `src/main/index.ts` and listed in `HostMethod`.

## Folders

| Folder            | Contents                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| `src/main`        | `ipc`, `processes` (supervisor, restorer), `security` (protocol, content policy, permissions)           |
| `src/preload`     | The three functions of the interface                                                                    |
| `src/renderer`    | React. `features/<name>` for each page, `components` for shared parts                                   |
| `src/core`        | `library`, `jobs`, `search`, `models`, `answering`, `summaries`, `insights`, `analysis`, `backup`, `db` |
| `src/parser`      | One file for each type of document, tables, text recognition, drawing                                   |
| `src/ai`          | llama.cpp behind the interface `InferenceProvider`                                                      |
| `src/shared`      | Types, texts of errors and the contract. Without Node or browser functions                              |
| `src/node-shared` | Messages, logs and the network block for all processes except the interface                             |
| `drizzle`         | Database migrations                                                                                     |

ESLint refuses an import from one process folder into another.

## The way of a document

```mermaid
flowchart LR
  scan["scan<br/>folders"] --> import["import<br/>hash, copy"] --> extract["extract<br/>text, tables"] --> chunk["chunk<br/>passages"]
  extract -->|scanned pages| recognise["recognise"] --> chunk
  chunk --> embed["embed<br/>vectors"]
  chunk --> analyse["analyse<br/>words, values"]
```

Each step is a job in the database ([`queue.ts`](../src/core/jobs/queue.ts)), so work continues after a
restart. Temporary failures are tried three times. Jobs in one lane share a limit, for example for how
many documents are read at the same time.

**Import.** The extension, the size and the first bytes decide whether a file is accepted. Its SHA-256
hash finds duplicates. The original is copied to `originals` under its hash and never changed.

**Incremental updates.** A file with the same size and time of change is skipped. Otherwise, its hash
decides. A changed file becomes a new version, and search switches to it in one transaction when its
passages are ready. Vectors belong to the text of a passage, so unchanged passages are not calculated
again. Old versions stay, because earlier answers refer to them. Settings can delete the unused ones.

**Reading.** See [document processing](document-processing.md).

## Interface and generated content

Answers with charts, tables and comparisons are [A2UI](https://a2ui.org/) messages from a fixed
catalogue ([`a2ui.ts`](../src/shared/a2ui.ts)). Code builds them, not the language model. The renderer
checks each message again and draws only the components of the catalogue. Text from documents is
always shown as text.

## Data on the disk

See [the database](database.md). The folder is `%APPDATA%\DocuMind` or `~/.config/DocuMind`:

| Path                        | Contents                                         |
| --------------------------- | ------------------------------------------------ |
| `library/library.db`        | Everything except files                          |
| `library/originals`         | Unchanged copies of all documents, by their hash |
| `library/models`            | Model files that were copied, not only linked    |
| `library/languages`         | Added languages for text recognition             |
| `library/migration-backups` | Copies of the database from before an update     |
| `library/opened`            | Copies for other applications                    |
| `logs`                      | Technical logs without private text              |

## Decisions

1. [The AI engine runs in a utility process](decisions/0001-inference-in-a-utility-process.md)
2. [sqlite-vec, and defaults from measurements](decisions/0002-search-and-model-defaults.md)
3. [Vectors in an ordinary table](decisions/0003-vectors-in-an-ordinary-table.md)
4. [A backup is a folder](decisions/0004-backups-are-folders.md)
