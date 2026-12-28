# DocuMind

An offline document intelligence application for Windows and Linux. Documents, search indexes, conversations and AI models stay on your computer.

DocuMind is in early development. Progress is tracked in the [milestones](https://github.com/Babban33/documind/milestones).

Read [how to install it](docs/packaging.md), and [what it protects against](docs/security.md).

## Development

Requires Node.js 24.15 or later.

```bash
npm install
npm run dev
```

`npm install` also downloads the Electron runtime. No environment file or API key is needed.

| Command                 | Purpose                                                    |
| ----------------------- | ---------------------------------------------------------- |
| `npm run dev`           | Start the application with live reload                     |
| `npm run build`         | Create a production build in `out/`                        |
| `npm start`             | Run the production build                                   |
| `npm run lint`          | Check code style and process boundaries                    |
| `npm run typecheck`     | Check types                                                |
| `npm run licenses`      | Check dependency licences                                  |
| `npm test`              | Run unit tests                                             |
| `npm run test:e2e`      | Run end-to-end tests against the production build in `out` |
| `npm run pack`          | Create the installers for this system in `release/`        |
| `npm run test:packaged` | Test the packaged application                              |
| `npm run pack:engine`   | Package the engine test application                        |
| `npm run test:engine`   | Test the inference engine, unpackaged and packaged         |
| `npm run bench:vectors` | Measure vector search speed                                |
| `npm run bench:models`  | Measure the speed and memory use of local models           |
| `npm run models:fetch`  | Download the models used by local tests (4.6 GB)           |

Engine tests that need a model are skipped when it is missing from `models/`. DocuMind itself never downloads models.

## Source layout

| Folder         | Purpose                                                   |
| -------------- | --------------------------------------------------------- |
| `src/main`     | Application lifecycle, windows and IPC checks             |
| `src/preload`  | The API exposed to the interface                          |
| `src/renderer` | The React interface                                       |
| `src/core`     | Database, ingestion, search, question answering, analysis |
| `src/parser`   | Document parsing and OCR                                  |
| `src/ai`       | Local model inference                                     |
| `src/shared`   | Types and contracts used by more than one process         |

`src/node-shared` holds code for every process except the interface.

Processes exchange typed messages. ESLint rejects imports from one process folder into another.
