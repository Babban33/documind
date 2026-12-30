# 4. A backup is a folder that is checked completely before it is used

Status: accepted

## Context

A library consists of one SQLite database, the stored originals and the added recognition languages. A backup must be consistent while DocuMind is in use, and a damaged backup must never replace working data. Large libraries can have tens of gigabytes.

## Decision

- A backup is a folder with `library.db`, `originals`, `languages` and `backup.json`. The last one lists every file with its size and SHA-256 hash, and is written last. An unfinished backup has "(incomplete)" in its name.
- The database is copied with the backup function of SQLite, which includes changes that are made in the meantime. The backup runs in the same lane as importing and deleting files, so no file changes between the copy of the database and the copies of the files.
- A separate process, the restorer, copies a backup next to the library and checks it there: every hash, the integrity of the database, its references, its version and whether every stored document is present. The library is only replaced after that.
- The core process puts a prepared library in place when it starts, before it opens the database. It moves files one after the other and can continue after an interruption.
- The replaced library is kept until the user deletes it, and the user can go back to it.
- Models are not part of a backup. The models of the computer and its hardware settings stay when a backup is restored.

## Reasons

- One archive file would need a format, and drives with FAT32 cannot hold files of more than 4 GB. The folder can be checked and read without DocuMind.
- The restorer also works if the library cannot be opened, which is when a backup is needed most. Checking a large database blocks its process, so the core process is not the place for it.
- Models are large, and the user has their files already.

## Consequences

- A backup is not encrypted.
- Restoring needs free disk space for a second library.
- A stored file that is damaged already is left out and reported, because the rest of the library is still worth a backup.
