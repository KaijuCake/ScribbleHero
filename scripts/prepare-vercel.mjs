import { mkdir, readdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

// Recovery uses the currently published, verified packs only during build.
// Supply local browser/*.json files or PAPERWARS_PACK_ORIGIN for a durable mirror.
// Recovered files are pinned to the known-good deployment bytes.
const origin = new URL(process.env.PAPERWARS_PACK_ORIGIN || 'https://paperwars-pied.vercel.app/');
if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash) {
  throw Error('PAPERWARS_PACK_ORIGIN must be a clean HTTPS base URL');
}
const packs = {
  'native-campaign.json': '69609ac45d47bd0cfa94977a93f612124ba51371',
  'artwork-v29.json': 'f9e81dd2e2ce6d26e7b9d1db921b5542f1abe320',
};
function validateCampaign(raw) {
  if (raw?.format !== 'paperwars-local-campaign-v1' || !raw.levels ||
      Object.keys(raw.levels).length !== 55) throw Error('Expected 55 native levels');
  let grand = 0;
  for (let i = 0; i < 55; i++) {
    const id = String((Math.floor(i / 5) + 1) * 10 + i % 5 + 1);
    const level = raw.levels[id];
    if (!level || !Array.isArray(level.waves) || !level.waves.length || level.waves.length > 100 ||
        !Number.isInteger(level.total) || level.total < 1 || level.total > 20000) throw Error('Invalid level ' + id);
    let total = 0;
    for (const wave of level.waves) {
      if (!Array.isArray(wave.events) || !wave.events.length || wave.events.length > 20000 ||
          !Number.isFinite(wave.endAt) || wave.endAt < 0 || wave.endAt > 3600000) throw Error('Invalid wave ' + id);
      let prev = -1;
      for (const e of wave.events) {
        if (!Array.isArray(e) || ![11, 12].includes(e.length)) throw Error('Invalid event ' + id);
        const [at, style, x, y, family, members, geometry, pattern, placement, motion, tag, edge] = e;
        if (e.length === 12 && (geometry !== 'block' || !Number.isInteger(edge) || edge < 0 || edge > 3) ||
            !Number.isFinite(at) || at < prev || at < 0 || at > 3600000 ||
            !Number.isInteger(style) || style < 0 || style >= 8 ||
            !Number.isFinite(x) || x < 18 || x > 942 || !Number.isFinite(y) || y < 36 || y > 522 ||
            !Number.isInteger(members) || members < 1 || members > 16 ||
            [family, geometry, pattern, placement, motion, tag].some(v => typeof v !== 'string' || v.length > 80)) {
          throw Error('Invalid spawn ' + id);
        }
        prev = at;
        total++;
      }
    }
    if (total !== level.total) throw Error('Mismatched spawn count ' + id);
    grand += total;
    if (grand > 250000) throw Error('Campaign too large');
  }
  console.log('Validated native campaign: 55 levels, ' + grand + ' spawn events');
}
async function readPack(name, hash) {
  let bytes;
  try { bytes = await readFile(join('browser', name)); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!bytes?.length) {
    const url = new URL(name, origin.href.endsWith('/') ? origin.href : origin.href + '/');
    console.log('Recovering missing ' + name + ' from verified deployed pack');
    const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error' });
    if (!response.ok) throw Error(name + ' recovery HTTP ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
    if (createHash('sha1').update(bytes).digest('hex') !== hash) throw Error(name + ' recovery checksum mismatch');
  }
  if (bytes.length > 10 * 1024 * 1024) throw Error(name + ' exceeds 10 MiB');
  const raw = JSON.parse(bytes.toString('utf8'));
  if (name === 'native-campaign.json') validateCampaign(raw);
  else if (!raw?.images || !Object.keys(raw.images).length || !raw.visuals) throw Error('Invalid artwork pack');
  return bytes;
}
const verified = await Promise.all(Object.entries(packs).map(async ([name, hash]) => [name, await readPack(name, hash)]));
await mkdir('dist', { recursive: true });
await copyFile('browser/index.html', 'dist/index.html');
for (const name of await readdir('browser')) {
  if (name.endsWith('.json') && !Object.hasOwn(packs, name)) await copyFile(join('browser', name), join('dist', name));
}
for (const [name, bytes] of verified) await writeFile(join('dist', name), bytes);
console.log('Static output ready: native campaign and artwork bundled locally.');
