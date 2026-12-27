// Fails when a dependency has a licence that has not been reviewed for distribution with the app.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const shipped = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'MIT',
  'OFL-1.1',
  'PSF-2.0',
  'Python-2.0',
  'Zlib',
]);
// Build and test tools are not distributed, so these are also acceptable for them.
const developmentOnly = new Set([...shipped, 'CC-BY-4.0', 'MPL-2.0', 'Public Domain', 'WTFPL']);

// These packages declare an unclear name. Their licence texts were read.
const reviewed = new Map([['node_modules/duck', 'BSD-2-Clause']]);

/** Accepts a single licence, a choice with an allowed option, or a set that is fully allowed. */
function isAllowed(license, allowed) {
  return (license ?? '')
    .replace(/^\(|\)$/g, '')
    .split(' OR ')
    .some((option) => option.split(' AND ').every((name) => allowed.has(name)));
}

const lockfile = resolve(import.meta.dirname, '..', 'package-lock.json');
const { packages } = JSON.parse(readFileSync(lockfile, 'utf8'));
const dependencies = Object.entries(packages).filter(([path]) => path !== '');

const rejected = dependencies.filter(
  ([path, { dev, license }]) =>
    !isAllowed(reviewed.get(path) ?? license, dev ? developmentOnly : shipped),
);

for (const [path, { version, license }] of rejected) {
  console.error(`${path}@${version}: ${license ?? 'no licence declared'}`);
}
if (rejected.length > 0) {
  console.error('Review these licences, then update scripts/check-licenses.js.');
  process.exit(1);
}
console.log(`${dependencies.length} dependency licences are acceptable.`);
