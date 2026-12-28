# Development

## Setup

You need Git, and Node.js 24.15 or later with npm. No compiler, Python, API key or environment file is
needed, because all native parts come as finished files.

```bash
git clone https://github.com/Babban33/documind.git
cd documind
git switch develop
npm install
npm run dev
```

`npm install` also downloads Electron. Start DocuMind, and add models under **Settings → Models**. For
the models of the tests, run `npm run models:fetch -- llm-small embedding` (1.4 GB) and choose the
folder `models`.

`npm run dev` uses the same library as an installed DocuMind. To use another one, name a folder:

```bash
npm run dev -- -- --user-data-dir=<folder>
```

On Ubuntu 23.10 and later, an unpacked Electron needs permission for its sandbox:
`sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`.

## Commands

The [README](../README.md#development) lists all commands. Before a pull request, run these:

```bash
npm run format && npm run lint && npm run typecheck && npm run licenses && npm test
npm run build && npm run test:e2e
```

## Tests

| Folder                       | What it tests                                                                              | Needs           |
| ---------------------------- | ------------------------------------------------------------------------------------------ | --------------- |
| `tests/unit/node`            | Units, and parts together with a real database, real files and a pretended model           |                 |
| `src/renderer/**/*.test.tsx` | Components of the interface                                                                |                 |
| `tests/e2e`                  | The built application, controlled like by a person. A pretended AI process answers at once | `npm run build` |
| `tests/engine`               | Answers, tables, summaries, comparisons, search and injected commands with real models     | Models          |
| `tests/packaged`             | The packaged application, its installers, and the full flow with real models               | `npm run pack`  |
| `tests/performance`          | Search in large libraries                                                                  |                 |

Tests that need a missing model are skipped, and say so. Three workflows run on GitHub:

- **CI**: format, lint, types, licences, unit and E2E tests on Windows and Linux.
- **Package**: builds the installers, then installs, updates and removes them on new systems.
- **Offline**: the full flow with real models while the network is blocked and watched.

The engine tests take some minutes. To try one question, set `DOCUMIND_TEST_QUESTION=rent`, and to
try another model, `DOCUMIND_TEST_LLM=Qwen3.5-4B-Q4_K_M`.

## Rules

- Branch from `develop`, and open the pull request against it. `main` holds releases.
- Dependencies have exact versions. What the background processes load at run time belongs in
  `dependencies`, everything else in `devDependencies` ([packaging](packaging.md#building)).
- `patches/` holds a change of `node-llama-cpp`. Check it with each update of that package
  ([decision 1](decisions/0001-inference-in-a-utility-process.md)).
- `xlsx` comes from `vendor/`, because the version on npm is old and has known faults.
- Zod stays at version 3 while A2UI needs it ([security](security.md#known-limits)).
- Do not put document text, questions, names or paths into a log. `tests/e2e/hostile.spec.ts` checks it.
- Do not add anything that needs a network. The Offline workflow would fail.
