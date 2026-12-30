# 3. Keep vectors in an ordinary table

Status: accepted

## Context

Vectors are stored by text and model, so that no text is processed twice. A `vec0` table of sqlite-vec would hold a second copy for search. Both copies would have to change together whenever a document is added, changed or deleted.

## Decision

Search compares the question with the stored vectors directly, with the distance function of sqlite-vec. The `VectorIndex` interface hides this, so a different index can replace it.

## Evidence

Times for the best 50 of 100,000 vectors with 768 dimensions, on the computer described in decision 2. Repeat them with `npm run bench:search`.

| Search                        | Time   |
| ----------------------------- | ------ |
| All documents                 | 176 ms |
| 90% of the documents          | 183 ms |
| 10% of the documents          | 25 ms  |
| One document                  | 6 ms   |
| Keyword, three frequent words | 127 ms |

The target was 500 ms. A `vec0` table took about 100 ms for all documents, but 45 ms or more with a filter.

Two details decide the speed:

- SQLite must read the file through memory mapping. Without it, a search takes about 480 ms. SQLite does not extend the mapping when the file grows, so the application repeats it.
- The order in which the tables are joined is fixed in the query. The order that SQLite chose took 764 ms.

## Consequences

- Vectors never differ from the passages, and deleted passages are never found.
- The time grows with the number of passages. Libraries far above 300,000 passages would need another index.
