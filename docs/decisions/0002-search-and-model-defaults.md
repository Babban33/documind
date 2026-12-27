# 2. Use sqlite-vec and size model defaults from measurements

Status: accepted, December 2026

## Test computer

Intel Core i5-1135G7 (4 cores), 11.7 GB of memory with about 4 GB free, Intel Iris Xe integrated graphics, Windows 11, Node.js 24.21.

Repeat the measurements with `npm run bench:vectors` and `npm run bench:models`.

## Vector search

Median time to find the 50 nearest vectors, with 768 dimensions:

| Vectors | Format  | All documents | 10% of documents | File size |
| ------- | ------- | ------------- | ---------------- | --------- |
| 10,000  | float32 | 31 ms         | 25 ms            | 32 MB     |
| 10,000  | int8    | 15 ms         | 7 ms             | 8 MB      |
| 100,000 | float32 | 307 ms        | 248 ms           | 312 MB    |
| 100,000 | int8    | 150 ms        | 74 ms            | 80 MB     |

**Decision:** use `sqlite-vec`. Both formats meet the 500 ms target at 100,000 vectors, so LanceDB is not needed. Search time grows with the number of vectors, so the target would be missed at roughly 160,000 float32 vectors or 330,000 int8 vectors.

Start with float32. The int8 format is faster and smaller but loses precision, and its effect on result quality has not been measured.

## Language models

1,024 prompt tokens, 48 generated tokens, 4,096-token context:

| Model             | Device | Load   | Prompt       | Generation    | Process memory |
| ----------------- | ------ | ------ | ------------ | ------------- | -------------- |
| Qwen3.5-2B Q4_K_M | CPU    | 2.8 s  | 195 tokens/s | 14.8 tokens/s | 2.0 GB         |
| Qwen3.5-2B Q4_K_M | Vulkan | 4.7 s  | 215 tokens/s | 9.1 tokens/s  | 3.3 GB         |
| Qwen3.5-4B Q4_K_M | CPU    | 4.5 s  | 62 tokens/s  | 6.6 tokens/s  | 4.3 GB         |
| Qwen3.5-4B Q4_K_M | Vulkan | 19.9 s | 96 tokens/s  | 3.8 tokens/s  | 3.0 GB         |

Each result is from one run. The engine chooses how much of a model to place on the GPU from the memory that is free at that moment, so Vulkan results can vary.

**Decisions:**

- Use the CPU by default on integrated graphics. Vulkan generated text about 40% more slowly here. Dedicated GPUs have not been tested.
- Recommend Qwen3.5-2B for computers like this one, and Qwen3.5-4B when more memory is free or a dedicated GPU is present.
- Set the evidence limit from the measured prompt speed instead of a fixed 3,000 tokens. That amount would take about 15 seconds to read with the 2B model and 48 seconds with the 4B model before the answer starts.

## Not yet known

- Answer quality. These defaults are based on speed and memory only. The labelled question set in issue #32 must confirm them.
- Models other than Qwen3.5.

## Later measurements

Measured on the same computer for the embedding and search work (issues #27 and #30).

| Work                                              | Processor | Integrated graphics |
| ------------------------------------------------- | --------- | ------------------- |
| Vector for a passage of 350 tokens (nomic-embed)  | 403 ms    | 143 ms              |
| Rank a passage of 350 tokens (bge-reranker-v2-m3) | 604 ms    | 370 ms              |

- The automatic setting therefore uses integrated graphics for vectors and ranking, but not for writing text.
- Reranking the best 10 passages takes 4 to 6 seconds, so it is optional and off by default.
