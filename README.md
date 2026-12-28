# DocuMind

DocuMind answers questions about your documents on your own computer. It reads, searches, summarises,
compares and charts them with local AI models. It never uses a network: no cloud, no accounts, no
telemetry.

It runs on 64-bit Windows and Linux.

## Getting started

1. [Install DocuMind](docs/packaging.md#installing), or [build it](docs/packaging.md#building).
2. Get two [model files](docs/ai.md#tested-models), and add them under **Settings → Models**. Import,
   search by words, tables and charts also work without them.
3. Add files or a folder in the library, and ask a question in the chat.

## Documentation

| For                      | Read                                                                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Everyone                 | [Installation](docs/packaging.md), [models and hardware](docs/ai.md), [known limitations](docs/limitations.md), [release notes](CHANGELOG.md)                                                                 |
| Security and privacy     | [Security](docs/security.md), [offline verification](docs/offline-verification.md)                                                                                                                            |
| Developers               | [Development and tests](docs/development.md), [architecture](docs/architecture.md), [database](docs/database.md), [document processing](docs/document-processing.md), [search and answers](docs/ai.md#search) |
| The state of the project | [Definition of Done](docs/definition-of-done.md)                                                                                                                                                              |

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
