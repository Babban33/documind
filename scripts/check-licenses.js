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
  'Python-2.0',
]);
// Build and test tools are not distributed, so these are also acceptable for them.
const developmentOnly = new Set([
  ...shipped,
  'CC-BY-4.0',
  'MPL-2.0',
  'Public Domain',
  'Python-2.0',
  'WTFPL',
]);

/** Accepts a single licence, or a choice such as `(MIT OR CC0-1.0)` with an allowed option. */
function isAllowed(license, allowed) {
  return (license ?? '')
    .replace(/^\(|\)$/g, '')
    .split(' OR ')
    .some((option) => allowed.has(option));
}

const lockfile = resolve(import.meta.dirname, '..', 'package-lock.json');
const { packages } = JSON.parse(readFileSync(lockfile, 'utf8'));
const dependencies = Object.entries(packages).filter(([path]) => path !== '');

const rejected = dependencies.filter(
  ([, { dev, license }]) => !isAllowed(license, dev ? developmentOnly : shipped),
);

for (const [path, { version, license }] of rejected) {
  console.error(`${path}@${version}: ${license ?? 'no licence declared'}`);
}
if (rejected.length > 0) {
  console.error('Review these licences, then update scripts/check-licenses.js.');
  process.exit(1);
}
console.log(`${dependencies.length} dependency licences are acceptable.`);
