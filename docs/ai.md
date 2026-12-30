# Models, search and answers

## Models

DocuMind includes no AI models and never downloads one. Add GGUF files under **Settings → Models**, as
single files or as a folder, from any drive. DocuMind reads the header of the file to find out what
the model is for, and refuses files that are damaged or that it cannot use. It can use the file where
it is, or make its own copy.

| Kind      | Needed for                                                                    |
| --------- | ----------------------------------------------------------------------------- |
| Language  | Questions, summaries, names, comparisons of texts, and charts from a question |
| Embedding | Search by meaning. Without it, search and answers use words only              |
| Reranker  | Optional. Sorts the best 10 results again, for 4 to 6 seconds on a laptop     |

Import, search by words, tables, charts, statistics and topics work without any model.

### Tested models

| Model                      | Kind      | File   | Memory       | Licence    |
| -------------------------- | --------- | ------ | ------------ | ---------- |
| Qwen3.5-2B Q4_K_M          | Language  | 1.3 GB | 2.0 GB       | Apache-2.0 |
| Qwen3.5-4B Q4_K_M          | Language  | 2.7 GB | 4.3 GB       | Apache-2.0 |
| nomic-embed-text-v1.5 Q8_0 | Embedding | 146 MB | about 0.3 GB | Apache-2.0 |
| bge-reranker-v2-m3 Q4_K_M  | Reranker  | 438 MB | about 0.6 GB | Apache-2.0 |

The memory of the language models was measured, that of the others is what DocuMind calculates from the
file.

`npm run models:fetch` downloads these files for developers and checks their hashes. A person without
the source code can download them from Hugging Face on any computer, and carry them over on a drive:
[Qwen3.5-2B](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF),
[Qwen3.5-4B](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF),
[nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF),
[bge-reranker-v2-m3](https://huggingface.co/gpustack/bge-reranker-v2-m3-GGUF).

Other GGUF models with a chat template, or with an embedding or ranking output, should work if
llama.cpp supports them. They have not been tested. Models for pictures and models that are divided
into several files are not supported. DocuMind knows the texts that the embedding models Nomic, E5,
EmbeddingGemma, Qwen3-Embedding, BGE, mxbai and Arctic expect before a question.

## Hardware

| Computer                       | Suggestion                                                           |
| ------------------------------ | -------------------------------------------------------------------- |
| 8 GB of memory                 | Qwen3.5-2B with nomic-embed-text. Close other large applications     |
| 16 GB of memory                | Qwen3.5-4B with nomic-embed-text                                     |
| Graphics processor with Vulkan | Used by itself if it has its own memory. Not tested with such a card |

A 64-bit x86 processor is needed. The application needs 550 MB on the disk, and the library needs space
for a copy of every document.

Measured on a laptop with an i5-1135G7 and 11.7 GB of memory, without a separate graphics card:

| Model      | Reads        | Writes        |
| ---------- | ------------ | ------------- |
| Qwen3.5-2B | 195 tokens/s | 14.8 tokens/s |
| Qwen3.5-4B | 62 tokens/s  | 6.6 tokens/s  |

The 20 questions of `tests/engine/answers.test.ts` took 10 to 21 seconds each with the 2B model.

### Loading

Before a model is loaded, [`memory-plan.ts`](../src/core/models/memory-plan.ts) compares what it needs
with the memory that is free, and keeps 0.5 GB for other programs. It chooses the processor or the
graphics processor, and the largest context that fits, up to 8,192 tokens unless Settings say
otherwise. A model that does not fit is refused with an explanation. If the graphics processor fails,
the model is loaded again without it. A model leaves the memory after 10 minutes without use.

Questions come first: they interrupt background work of the same model, which starts again later.

To use another engine, implement `InferenceProvider`
([`inference.ts`](../src/node-shared/inference.ts)). `tests/unit/node/provider-contract.ts` checks an
implementation.

## Search

- **Words:** SQLite FTS5 with BM25. Text in quotation marks must appear exactly.
- **Meaning:** the distance between the vector of the question and those of all passages, with
  sqlite-vec. It takes 176 ms for 100,000 passages
  ([decision 3](decisions/0003-vectors-in-an-ordinary-table.md)).
- **Hybrid:** the best 50 of both, joined by their positions (reciprocal rank fusion).

Results for 30 questions about 30 short texts (`tests/engine/relevance.test.ts`), as the share of
questions for which the right text is first, or among the first five:

| Search                 | Questions in other words | Exact terms |
| ---------------------- | ------------------------ | ----------- |
| Words                  | 10% / 25%                | 100% / 100% |
| Meaning                | 80% / 95%                | 90% / 100%  |
| Hybrid                 | 60% / 95%                | 100% / 100% |
| Hybrid with a reranker | 95% / 95%                | 100% / 100% |

This small set compares the methods. It does not predict the quality for other documents.

## Answers

[`answering.ts`](../src/core/answering/answering.ts) follows these steps:

1. **Understand.** The model completes a follow-up question and names its kind: a fact, a comparison, an
   overview, a calculation or a chart.
2. **Search** with the hybrid method, within the chosen documents and folders. For a comparison, each
   document is searched separately. For an overview, passages come from the whole length of up to 8
   documents.
3. **Calculate**, if the question needs numbers from a table. The model only chooses the table, the
   columns and the filters from a list. Code does the arithmetic and draws the chart.
4. **Choose evidence.** At most 12 passages, and only as much as the model reads in about 10 seconds. The
   speed is measured with every answer.
5. **Write.** The model gets the passages as quotations with tags, and has to name a tag for each
   statement. If they do not contain the answer, it writes a refusal, and DocuMind says so.
6. **Check** ([`citations.ts`](../src/core/answering/citations.ts)). Tags without a passage are removed.
   Numbers, currencies and quotations are compared with the cited passages. What is not there is
   marked as not confirmed, and statements without a source as an interpretation.

A click on a citation opens the document at the page, paragraph or cells, with the passage
highlighted.

Summaries, names and comparisons use the same quotations and checks. Long documents are read in parts,
and finished parts are stored, so that interrupted work continues. Topics, similar documents, shared
text, values such as amounts and dates, and statistics are calculated by code without a model.
