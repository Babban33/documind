# Database

One SQLite file, `library.db`, holds everything except the files themselves. Only the core process
opens it. The schema is in [`schema.ts`](../src/core/db/schema.ts), and the migrations are in
[`drizzle`](../drizzle).

| Area          | Tables                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| Library       | `folders`, `blobs`, `documents`, `document_versions`, `import_issues`, `skipped_files`                           |
| Content       | `segments` (pages, sections, blocks of rows), `chunks` (passages), `data_tables`, `data_rows`                    |
| Search        | `chunks_fts` (FTS5 word index, kept up to date by triggers), `embedding_indexes`, `embeddings`, `search_history` |
| Models        | `models`                                                                                                         |
| Work          | `jobs`                                                                                                           |
| Conversations | `conversations`, `messages`, `citations`                                                                         |
| Results       | `summaries`, `summary_sources`, `summary_notes`, `comparisons`                                                   |
| Analysis      | `document_analyses`, `document_terms`, `fingerprints`, `shared_texts`, `entities`                                |
| Application   | `settings`                                                                                                       |

```mermaid
erDiagram
  folders ||--o{ documents : contains
  documents ||--|{ document_versions : has
  blobs ||--o{ document_versions : "original of"
  document_versions ||--o{ segments : has
  segments ||--o{ chunks : "divided into"
  document_versions ||--o{ data_tables : has
  data_tables ||--o{ data_rows : has
  chunks }o--o| embeddings : "by text and model"
  conversations ||--o{ messages : has
  messages ||--o{ citations : has
  document_versions |o--o{ citations : "evidence in"
```

## Rules

- **Versions.** `documents.current_version_id` names the version that search uses. It changes in the
  same transaction as the passages, so a search never sees half a document.
- **Citations** keep their own copy of the passage, the name and the place. They stay readable after
  the document changed or was removed.
- **Vectors** belong to the hash of a text and the hash of a model. Equal text is calculated once, and
  vectors of two models are never compared. After a change of the model, the old index stays in use
  until the new one is complete.
- **Deleting** a document deletes everything that belongs to it through foreign keys. Files that no
  version needs are removed afterwards. Deleted text is overwritten (`secure_delete`).
- **Damage.** The file uses a write-ahead log, so a sudden end of the application loses no finished
  work. If the database cannot be opened, DocuMind offers to restore a backup.

## Changing the schema

1. Change `schema.ts`.
2. Run `npx drizzle-kit generate --name <what-changes>` and read the SQL that it writes.
3. Never change a migration that was released.

Before an update, DocuMind stores a copy in `migration-backups` and keeps the last three. A database
from a newer version is refused, and not changed.
