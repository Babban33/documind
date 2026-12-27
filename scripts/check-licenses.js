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
]);
// Build and test tools are not distributed, so these are also acceptable for them.
const developmentOnly = new Set([...shipped, 'CC-BY-4.0', 'MPL-2.0']);

const lockfile = resolve(import.meta.dirname, '..', 'package-lock.json');
const { packages } = JSON.parse(readFileSync(lockfile, 'utf8'));
const dependencies = Object.entries(packages).filter(([path]) => path !== '');

const rejected = dependencies.filter(
  ([, { dev, license }]) => !(dev ? developmentOnly : shipped).has(license),
);

for (const [path, { version, license }] of rejected) {
  console.error(`${path}@${version}: ${license ?? 'no licence declared'}`);
}
if (rejected.length > 0) {
  console.error('Review these licences, then update scripts/check-licenses.js.');
  process.exit(1);
}
console.log(`${dependencies.length} dependency licences are acceptable.`);
