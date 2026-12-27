# 1. Run the inference engine in a utility process

Status: accepted, December 2026

## Context

DocuMind runs local models with `node-llama-cpp`, which loads native code. A crash or an out-of-memory failure in that code ends the process that hosts it. The library's Electron guide only describes use in the main process, where such a failure would close the application.

## Decision

Run the engine in an Electron utility process, started and supervised by the main process.

Load it with `build: 'never'` and `skipDownload: true`, so that it never compiles or downloads anything at runtime.

Patch one function in the library. Before loading a GPU binary on Windows, or any prebuilt binary on Linux, the engine tests it in a forked Node process. Electron refuses that fork when the `RunAsNode` fuse is off, and the engine then reports `NoBinaryFoundError`. The patch skips the test in a utility process, which is already isolated. The upstream report is [issue 698](https://github.com/withcatai/node-llama-cpp/issues/698).

## Alternatives

- **Main process:** documented by the library, but a native crash closes the application.
- **Leave the `RunAsNode` fuse on:** needs no patch, but lets other programs use DocuMind's executable as a general Node runtime.

## Evidence

The tests in `tests/engine` run the engine unpackaged and in a packaged build with the fuse off.

| Check                                                | Windows, CPU | Windows, Vulkan | Linux CI |
| ---------------------------------------------------- | ------------ | --------------- | -------- |
| Engine starts in a utility process                   | Pass         | Pass            | Pass     |
| Application survives when the process is killed      | Pass         | Pass            | Pass     |
| Text streaming, cancellation, JSON output, unloading | Pass         | Pass            | Not run  |
| Embeddings and reranking                             | Not run      | Pass            | Not run  |

CI has no model weights, so tests that need them are skipped there. Linux has not been tested with a real model. The Linux runner has no GPU, so Vulkan is untested on Linux.

Model architectures loaded so far: `qwen35`, `nomic-bert` and `bert`. Granite, Phi and Gemma models have not been tested.

## Consequences

- The patch in `patches/` must be reviewed whenever `node-llama-cpp` is updated. The packaged engine tests fail if it is still needed and missing.
- Because the self-test is skipped, an incompatible GPU binary ends the AI process. The main process must notice this and restart it in CPU mode.
- The native packages must stay outside the application archive.
