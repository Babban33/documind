# Definition of Done

Every condition of the project, with the tests or documents that show it. The CI, Package and Offline
workflows run on Windows and Linux. The tests in `tests/engine` need real models, so they ran on the
development computer (Windows 11) and not in CI. What is known to be missing or weak is in
[Known limitations](limitations.md).

## Application

|     | Condition                              | Evidence                                                                                                       |
| --- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | ✅ The Electron application launches   | [launch](../tests/e2e/launch.spec.ts), [packaged](../tests/packaged/packaged.spec.ts)                          |
| 2   | ✅ The interface is complete and works | [interface](../tests/e2e/interface.spec.ts), [dashboard](../tests/e2e/dashboard.spec.ts), every other E2E test |
| 3   | ✅ Startup does not need the internet  | [full-flow](../tests/packaged/full-flow.spec.ts), [offline results](offline-verification.md)                   |
| 4   | ✅ Production packaging works          | [installer](../tests/packaged/installer.spec.ts), [package](../.github/workflows/package.yml)                  |

## Documents

|     | Condition                                   | Evidence                                                                                                                                                                                                           |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 5   | ✅ Upload of several documents              | [import](../tests/e2e/import.spec.ts)                                                                                                                                                                              |
| 6   | ✅ Upload of folders with everything inside | [import](../tests/e2e/import.spec.ts), [folder-scanner](../tests/unit/node/folder-scanner.test.ts)                                                                                                                 |
| 7   | ✅ Supported types are parsed correctly     | [pdf](../tests/unit/node/pdf.test.ts), [docx](../tests/unit/node/docx.test.ts), [sheet](../tests/unit/node/sheet.test.ts), [text](../tests/unit/node/text.test.ts), [packaged](../tests/packaged/packaged.spec.ts) |
| 8   | ✅ OCR works locally                        | [ocr](../tests/e2e/ocr.spec.ts), [ocr](../tests/unit/node/ocr.test.ts), [recognition](../tests/unit/node/recognition.test.ts)                                                                                      |
| 9   | ✅ Extracted contents are stored locally    | [extraction](../tests/unit/node/extraction.test.ts), [database](../tests/unit/node/database.test.ts)                                                                                                               |
| 10  | ✅ Original files stay accessible           | [viewer](../tests/e2e/viewer.spec.ts), [content-store](../tests/unit/node/content-store.test.ts)                                                                                                                   |
| 11  | ✅ The processing status is accurate        | [import](../tests/e2e/import.spec.ts), [queue](../tests/unit/node/queue.test.ts)                                                                                                                                   |

## Local AI

|     | Condition                                      | Evidence                                                                                                                       |
| --- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 12  | ✅ Language models can be imported             | [models](../tests/e2e/models.spec.ts), [models](../tests/unit/node/models.test.ts), [inspect](../tests/engine/inspect.test.ts) |
| 13  | ✅ Language models can be loaded               | [provider](../tests/engine/provider.test.ts), [memory-plan](../tests/unit/node/memory-plan.test.ts)                            |
| 14  | ✅ Language models answer                      | [answers](../tests/engine/answers.test.ts), [provider](../tests/engine/provider.test.ts)                                       |
| 15  | ✅ Vectors are created locally                 | [provider](../tests/engine/provider.test.ts), [embeddings](../tests/unit/node/embeddings.test.ts)                              |
| 16  | ✅ Vectorisation works offline                 | [full-flow](../tests/packaged/full-flow.spec.ts), [offline results](offline-verification.md)                                   |
| 17  | ✅ The vectors persist                         | [full-flow](../tests/packaged/full-flow.spec.ts), [vector-search](../tests/unit/node/vector-search.test.ts)                    |
| 18  | ✅ Search by meaning works                     | [relevance](../tests/engine/relevance.test.ts), [search](../tests/e2e/search.spec.ts)                                          |
| 19  | ✅ Hybrid search works                         | [relevance](../tests/engine/relevance.test.ts), [hybrid-search](../tests/unit/node/hybrid-search.test.ts)                      |
| 20  | ✅ Questions are answered without the internet | [full-flow](../tests/packaged/full-flow.spec.ts), [offline results](offline-verification.md)                                   |

## Document intelligence

|     | Condition                              | Evidence                                                                                                                                                 |
| --- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 21  | ✅ Questions across several documents  | [answers](../tests/engine/answers.test.ts), [chat](../tests/e2e/chat.spec.ts)                                                                            |
| 22  | ✅ Answers contain verifiable evidence | [citations](../tests/unit/node/citations.test.ts), [answers](../tests/engine/answers.test.ts)                                                            |
| 23  | ✅ Citations lead to their source      | [chat](../tests/e2e/chat.spec.ts), [viewer](../tests/e2e/viewer.spec.ts), [full-flow](../tests/packaged/full-flow.spec.ts)                               |
| 24  | ✅ Incremental updates work            | [updates](../tests/e2e/updates.spec.ts), [updates](../tests/unit/node/updates.test.ts)                                                                   |
| 25  | ✅ Summaries work                      | [summaries](../tests/engine/summaries.test.ts), [summary](../tests/e2e/summary.spec.ts)                                                                  |
| 26  | ✅ Comparisons work                    | [insights](../tests/engine/insights.test.ts), [insights](../tests/e2e/insights.spec.ts), [table-comparison](../tests/unit/node/table-comparison.test.ts) |
| 27  | ✅ Data extraction works               | [tables](../tests/e2e/tables.spec.ts), [data-tables](../tests/unit/node/data-tables.test.ts), [layout-tables](../tests/unit/node/layout-tables.test.ts)  |
| 28  | ✅ Charts work                         | [tables](../tests/engine/tables.test.ts), [tables](../tests/e2e/tables.spec.ts), [charts](../tests/unit/node/charts.test.ts)                             |

## Persistence and reliability

|     | Condition                        | Evidence                                                                                                                                                        |
| --- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 29  | ✅ The database persists         | [database](../tests/unit/node/database.test.ts), [installer](../tests/packaged/installer.spec.ts)                                                               |
| 30  | ✅ A restart keeps the indexes   | [full-flow](../tests/packaged/full-flow.spec.ts), [packaged](../tests/packaged/packaged.spec.ts)                                                                |
| 31  | ✅ Conversations persist         | [chat](../tests/e2e/chat.spec.ts), [full-flow](../tests/packaged/full-flow.spec.ts)                                                                             |
| 32  | ✅ The model settings persist    | [models](../tests/e2e/models.spec.ts), [dashboard](../tests/e2e/dashboard.spec.ts), [settings](../tests/unit/node/settings.test.ts)                             |
| 33  | ✅ The index stays consistent    | [chunking](../tests/unit/node/chunking.test.ts), [updates](../tests/unit/node/updates.test.ts), [vector-search](../tests/unit/node/vector-search.test.ts)       |
| 34  | ✅ Limited resources are handled | [memory-plan](../tests/unit/node/memory-plan.test.ts), [runtime](../tests/unit/node/runtime.test.ts), [hostile-files](../tests/unit/node/hostile-files.test.ts) |

## Security and offline operation

|     | Condition                                 | Evidence                                                                                                    |
| --- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 35  | ✅ Security requirements are validated    | [Security](security.md), [security](../tests/e2e/security.spec.ts), [hostile](../tests/e2e/hostile.spec.ts) |
| 36  | ✅ No cloud AI                            | [offline results](offline-verification.md), [package.json](../package.json)                                 |
| 37  | ✅ No external service for vectors        | [offline results](offline-verification.md)                                                                  |
| 38  | ✅ No hosted vector database              | [offline results](offline-verification.md), [decision 3](decisions/0003-vectors-in-an-ordinary-table.md)    |
| 39  | ✅ No internet connection at runtime      | [offline results](offline-verification.md), [processes](../tests/e2e/processes.spec.ts)                     |
| 40  | ✅ Offline operation is verified by tests | [offline results](offline-verification.md), [offline](../.github/workflows/offline.yml)                     |

## Engineering and delivery

|     | Condition                                | Evidence                                                                                                              |
| --- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 41  | ✅ Unit tests pass                       | [ci](../.github/workflows/ci.yml)                                                                                     |
| 42  | ✅ Integration tests pass                | [ci](../.github/workflows/ci.yml), parts with a real database and real files in [tests/unit/node](../tests/unit/node) |
| 43  | ✅ Critical E2E workflows pass           | [ci](../.github/workflows/ci.yml), [package](../.github/workflows/package.yml)                                        |
| 44  | ✅ Production builds succeed             | [ci](../.github/workflows/ci.yml), [package](../.github/workflows/package.yml)                                        |
| 45  | ✅ The documentation is complete         | [README](../README.md#documentation)                                                                                  |
| 46  | ✅ GitHub issues are tracked             | [Issues 5 to 45](https://github.com/Babban33/documind/issues?q=is%3Aissue)                                            |
| 47  | ✅ Branches and commits are pushed       | [Pull requests 46 to 87](https://github.com/Babban33/documind/pulls?q=is%3Apr+is%3Amerged)                            |
| 48  | ✅ The work is integrated into `develop` | [develop](https://github.com/Babban33/documind/tree/develop)                                                          |

Report generation is excluded from the product, and there is none.
