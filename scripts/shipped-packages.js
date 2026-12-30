// Finds the packages that users receive: the ones that the main processes load at run time, and the
// ones that the build puts into the files of the interface.
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (file) => readFileSync(resolve(root, file), 'utf8');

const manifest = JSON.parse(read('package.json'));
export const { packages } = JSON.parse(read('package-lock.json'));

/** Development dependencies whose code the build copies into the interface. */
function bundledNames() {
  const source = globSync(['src/renderer/**/*.{ts,tsx,css}', 'src/shared/**/*.ts'], { cwd: root })
    .filter((file) => !/\.test\.tsx?$/.test(file))
    .map(read)
    .join('\n');
  return Object.keys(manifest.devDependencies).filter((name) =>
    [`'${name}'`, `'${name}/`, `"${name}"`, `"${name}/`].some((text) => source.includes(text)),
  );
}

/** Finds an installed package in the way that Node does: next to its user, or else further up. */
function locate(name, user) {
  for (
    let folder = user;
    ;
    folder = folder.slice(0, Math.max(0, folder.lastIndexOf('/node_modules/')))
  ) {
    const path = `${folder ? `${folder}/` : ''}node_modules/${name}`;
    if (packages[path]) return path;
    if (!folder) return undefined;
  }
}

/** The paths of all shipped packages in the lock file, with the packages that they need. */
export function shippedPackages() {
  const found = new Set();
  const add = (name, user) => {
    const path = locate(name, user);
    if (!path || found.has(path)) return;
    found.add(path);
    const { dependencies, optionalDependencies, peerDependencies, peerDependenciesMeta } =
      packages[path];
    const needed = Object.keys({ ...dependencies, ...optionalDependencies });
    const peers = Object.keys(peerDependencies ?? {}).filter(
      (peer) => !peerDependenciesMeta?.[peer]?.optional,
    );
    for (const next of [...needed, ...peers]) add(next, path);
  };
  for (const name of [...Object.keys(manifest.dependencies), ...bundledNames()]) add(name, '');
  return found;
}
