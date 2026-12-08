import { execFile } from 'node:child_process';
import { access, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const convert = promisify(execFile);
const root = new URL('../', import.meta.url);
const output = fileURLToPath(new URL('assets/images/stills/', root));
const collections = await Promise.all(['characters', 'souvenirs'].map(async name =>
  JSON.parse(await readFile(new URL(`data/${name}.json`, root), 'utf8'))));
const cdn = process.argv.find(arg => arg.startsWith('--cdn='))?.slice('--cdn='.length);
const force = process.argv.includes('--force');
const keyOf = record => (record.clé_image || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9_-]+/gi, '-');
const records = collections.flat().filter(keyOf);
if (new Set(records.map(record => keyOf(record).toLowerCase())).size !== records.length) {
  throw new Error('Plusieurs illustrations ont le même nom de fichier.');
}
await mkdir(output, { recursive: true });

async function generate(record, destination) {
  const source = record.url_image;
  if (!source) throw new Error(`Illustration introuvable : ${record.clé_image}`);
  const requests = cdn ? ['640', '480'].map(width => `${cdn}/.netlify/images?${new URLSearchParams({ url: source, w: width, fm: 'jpg', q: width === '640' ? '86' : '72' })}`) : [];
  if (source.includes('/revision/latest?')) requests.push(source.split('?')[0] + '/scale-to-width-down/640');
  requests.push(source);
  for (const url of requests) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) {
        await response.body?.cancel();
        continue;
      }
      const input = Buffer.from(await response.arrayBuffer());
      const child = convert('convert', ['-[0]', '-resize', '640x>', '-strip', '-quality', '81', `webp:${destination}.tmp`]);
      child.child.stdin.on('error', () => {});
      child.child.stdin.end(input);
      await child;
      await rename(`${destination}.tmp`, destination);
      return;
    } catch {
      await rm(`${destination}.tmp`, { force: true });
    }
  }
  throw new Error(`Aperçu introuvable : ${record.clé_image}`);
}

const failures = [];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let record = records.shift(); record; record = records.shift()) {
    const destination = join(output, `${keyOf(record)}.webp`);
    if (!force && await access(destination).then(() => true, () => false)) continue;
    await generate(record, destination).catch(error => failures.push(error.message));
  }
}));

if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
}
