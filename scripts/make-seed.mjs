// Packs shop/ into the Worker, so every site that installs Durga starts with its own copy of the demo shop.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const walk = (p) => readdirSync(root + p, { withFileTypes: true }).filter((e) => !e.name.startsWith('.')).flatMap((e) => e.isDirectory() ? walk(`${p}/${e.name}`) : [`${p}/${e.name}`]);
export const seed = () => Object.fromEntries(walk('shop').sort().map((p) => [p, readFileSync(root + p, 'utf8')]));
if (process.argv[1] === fileURLToPath(import.meta.url)) { writeFileSync(`${root}worker/src/seed.json`, JSON.stringify(seed(), null, 1) + '\n'); console.log(Object.keys(seed()).length, 'files packed'); }
