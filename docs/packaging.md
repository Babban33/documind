# Packaging and installation

## Installing

| System                 | File                                       | Notes                                                       |
| ---------------------- | ------------------------------------------ | ----------------------------------------------------------- |
| Windows 10 and 11, x64 | `DocuMind-<version>-win-x64.exe`           | Installs for the current user, without administrator rights |
| Debian and Ubuntu, x64 | `DocuMind-<version>-linux-amd64.deb`       | `sudo apt install ./DocuMind-<version>-linux-amd64.deb`     |
| Other Linux, x64       | `DocuMind-<version>-linux-x86_64.AppImage` | Make it executable, then start it. Needs FUSE 2             |

No internet connection is needed to install or to use DocuMind. The files contain everything except
the AI models: the interface, the text recognition with English, and the engine for processors and
for graphics processors with Vulkan. macOS is not supported.

Models are separate files, because of their size and their own licences. Add them in the application
under Models, from any folder or drive.

### The Windows warning

The installer is **not signed**, because a certificate costs money every year. So Windows shows
"Windows protected your PC" with an unknown publisher. To continue, choose **More info**, then **Run
anyway**. Do this only with a file from this repository, or one that you built yourself. Compare its
checksum if someone else gave it to you:

```powershell
Get-FileHash .\DocuMind-0.1.0-win-x64.exe
```

Computers that are managed by an organisation can block programs without a signature completely.

### The AppImage and the sandbox

Ubuntu 23.10 and later stop programs from creating a sandbox, unless a profile allows it. The `deb`
package installs such a profile. The AppImage cannot, so it may not start there. Use the `deb`
package on these systems. Do not start DocuMind with `--no-sandbox`, because that removes a
protection against hostile documents.

## Your data

| System  | Folder               |
| ------- | -------------------- |
| Windows | `%APPDATA%\DocuMind` |
| Linux   | `~/.config/DocuMind` |

The library is never inside of the installation folder. An update keeps it, and changes the database
to the new version after it made a copy. Removing the application also keeps it. Delete the folder by
hand if you no longer want it.

DocuMind does not look for updates. Install a newer version over the old one.

## Building

```bash
npm ci
npm run pack
```

This builds the application, collects the licences of all shipped packages, and writes the installers
for the current system to `release/`. electron-builder downloads its tools the first time. Each
system can only build its own packages, because the native files come from npm for that system.

- `dependencies` in `package.json` are packages that the background processes load at run time. Only
  these are copied. Everything that the interface uses is in `devDependencies`, because the build
  already puts it into `out/renderer`.
- [`electron-builder.yml`](../electron-builder.yml) leaves out what is not used, such as the engine
  for CUDA (500 MB). Native files are outside of the application archive.
- Fuses in the program file turn off Node's command line, its debugger and `NODE_OPTIONS`. The archive
  is checked when the application starts, and no other code can be loaded in its place.

## Testing

`npm run test:packaged` starts the packaged application. It reads one document of every type, with
text recognition, searches, restarts, and checks that every process has no network. If the models of
`npm run models:fetch` are there, it also searches by meaning, asks a question and draws a chart.

The [Package workflow](../.github/workflows/package.yml) does this on new Windows and Ubuntu systems.
There it also installs a version, adds documents, installs a newer version over it, and removes it,
and checks that the documents are still there. Start this workflow by hand on GitHub to get the
installers as downloads.
