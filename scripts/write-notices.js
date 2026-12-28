// Collects the licence texts of all packages that users receive in out/THIRD-PARTY-NOTICES.txt.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { packages, shippedPackages } from './shipped-packages.js';

const root = resolve(import.meta.dirname, '..');
const line = '='.repeat(80);
const isLicence = (name) => /^(licen[cs]e|copying|notice)/i.test(name);

const notices = [...shippedPackages()]
  .sort()
  // Packages for other systems are in the lock file, but not on this computer.
  .filter((path) => existsSync(join(root, path)))
  .map((path) => {
    const folder = join(root, path);
    const { version, license } = packages[path];
    const texts = readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && isLicence(entry.name))
      .map((entry) => readFileSync(join(folder, entry.name), 'utf8').trim());
    const { author, repository } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const source = [author?.name ?? author, repository?.url ?? repository].filter(Boolean);
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    return [line, `${name} ${version}`, `Licence: ${license}`, ...source, '', ...texts].join('\n');
  });

const introduction = `DocuMind contains the following software and data.
The licences of Electron and Chromium are in LICENSE.electron.txt and LICENSES.chromium.html.
`;
mkdirSync(join(root, 'out'), { recursive: true });
writeFileSync(
  join(root, 'out/THIRD-PARTY-NOTICES.txt'),
  `${[introduction, ...notices].join('\n\n')}\n`,
);
console.log(`Wrote the notices of ${notices.length} packages.`);
