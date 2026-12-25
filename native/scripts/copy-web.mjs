import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, '..');
const website = path.resolve(project, '..');
const out = path.join(project, 'www');
const skip = new Set(['native', 'supabase', 'database', 'tests', '.git', 'node_modules', '.netlify']);
await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(out, { recursive: true });
for (const entry of await fs.readdir(website, { withFileTypes: true })) {
  if (skip.has(entry.name) || entry.name.endsWith('.zip') || entry.name.startsWith('README-')) continue;
  const src = path.join(website, entry.name);
  const dst = path.join(out, entry.name);
  if (entry.isDirectory()) await fs.cp(src, dst, { recursive: true, filter: p => !p.split(path.sep).some(part => skip.has(part) || part === 'node_modules') });
  else if (entry.isFile()) await fs.copyFile(src, dst);
}
console.log(`Copied PEAKZONE web app into ${out}`);
