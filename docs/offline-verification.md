# Offline verification

DocuMind must not need a network, and must not try to use one. A test inside of the application could
miss an attempt, so these tests watch from the outside, with the packaged application.

## What is done

[`full-flow.spec.ts`](../tests/packaged/full-flow.spec.ts) uses the application like a person, with
Qwen3.5-2B and nomic-embed-text:

1. Start the application with an empty library and models that were added before.
2. Import a DOCX, PDF, XLSX, CSV, Markdown and PNG file, with text recognition.
3. Calculate vectors, and find a text by its meaning with other words.
4. Ask for a chart from a spreadsheet.
5. Ask a question, check the answer, and open the page of its citation.
6. Close and start the application again. Documents, both kinds of search and the conversation are there.

The logs must not contain any connection that the application refused by itself.

## How the network is watched

| System  | The network                                                                            | What is recorded                                                                                           |
| ------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Linux   | A separate network namespace, whose only way out is an interface that drops everything | Every TCP and UDP packet that leaves, and every name lookup, also to a service on the same computer        |
| Windows | A firewall rule blocks `DocuMind.exe`                                                  | Every connection of every DocuMind process, allowed or blocked, and every name lookup, from the event logs |

Before each run, `curl` tries to reach the internet in the same way. The run only counts if that was
blocked and recorded.

## Results

[Run 52358487937](https://github.com/Babban33/documind/actions/runs/52358487937) on 28 December 2026, commit
`d8b2a05`, on new systems from GitHub:

|                                      | Ubuntu 24.04 | Windows Server 2025 |
| ------------------------------------ | ------------ | ------------------- |
| Control: `curl` blocked and recorded | 11 packets   | 2 addresses, 1 name |
| Full flow                            | Passed       | Passed              |
| Attempts to reach another computer   | **0**        | **0**               |
| Names looked up                      | **0**        | **0**               |

On Windows, 16 processes of DocuMind were watched. They had two connections, both on the same computer:
the test uses them to control the window.

The first run on Linux recorded 16 packets with name lookups. They disappeared when the test was no
longer started through `npm`, which looks for updates of itself. The application was not changed.

## Repeating it

The [Offline workflow](../.github/workflows/offline.yml) runs both when the packaging, the network
rules, the dependencies or these tests change. On your own computer:

```bash
npm run models:fetch -- llm-small embedding
npm run pack
scripts/verify-offline-linux.sh      # Linux, asks for the password of sudo
```

On Windows, start `scripts/verify-offline-windows.ps1` as an administrator instead. It changes the
firewall and the audit settings while it runs, and sets them back.

## What this does not show

- The test watches the actions above, not every function. The [security tests](security.md) also check
  that each process refuses connections.
- A graphics driver or the operating system can use the network by themselves.
