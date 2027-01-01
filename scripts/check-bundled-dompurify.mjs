#!/usr/bin/env node
// Fails the build when the browser bundle ships a DOMPurify copy other than
// the patched one in node_modules (DEPS-001, 2027-01-01 audit).
//
// monaco-editor vendors its own DOMPurify. The package.json override never
// reached that copy, so 4.0.1 shipped DOMPurify 3.4.17 while `npm audit`
// showed 3.5.1. vite.config.ts now points Monaco at the real package; this
// check reads what actually ships in dist/public/assets.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Every DOMPurify version string in a (minified) bundle. DOMPurify sets
 * `version` and then `removed = []` on its instance; minifiers keep both.
 */
export function findDompurifyVersions(code) {
  const found = [];
  const re = /\.version\s*=\s*[`"'](\d+\.\d+\.\d+)[`"']\s*[,;]\s*[\w$]+\.removed\s*=\s*\[\]/g;
  for (const m of code.matchAll(re)) found.push(m[1]);
  return found;
}

function main() {
  const installed = JSON.parse(readFileSync(path.join(root, 'node_modules', 'dompurify', 'package.json'), 'utf8')).version;
  const assets = path.join(root, 'dist', 'public', 'assets');
  const shipped = new Map();
  for (const name of readdirSync(assets)) {
    if (!name.endsWith('.js')) continue;
    for (const v of findDompurifyVersions(readFileSync(path.join(assets, name), 'utf8'))) {
      shipped.set(name, [...(shipped.get(name) ?? []), v]);
    }
  }
  const wrong = [...shipped].filter(([, versions]) => versions.some((v) => v !== installed));
  if (wrong.length > 0) {
    for (const [name, versions] of wrong) console.error(`${name}: DOMPurify ${versions.join(', ')} (expected ${installed})`);
    console.error('The bundle ships a DOMPurify copy other than the patched package. See vite.config.ts (DEPS-001).');
    process.exit(1);
  }
  console.log(
    shipped.size === 0
      ? 'No DOMPurify copy in the bundle.'
      : `DOMPurify ${installed} in ${[...shipped.keys()].join(', ')}; no other copy ships.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
