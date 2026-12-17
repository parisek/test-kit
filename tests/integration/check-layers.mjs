// Runs the browser check of each 1.9 capture artifact (section 6, "New layers"): every `.mjs` file in `layers/`, one
// child process each, in name order. One CI step runs this file, so a new layer adds its check without a workflow change.
import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const folder = join(dirname(fileURLToPath(import.meta.url)), 'layers');
const files = (await readdir(folder)).filter(name => /^[a-z0-9-]+\.mjs$/.test(name)).sort();
if (!files.length) throw new Error('No layer check found.');
for (const name of files) {
  const result = spawnSync(process.execPath, [join(folder, name)], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`The layer check ${name} fails.`);
}
console.log(`Layer checks pass: ${files.join(', ')}.`);
