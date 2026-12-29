// Offline operator command. Never sends, stages or commits files.
import {readFileSync, writeFileSync, mkdirSync, existsSync, renameSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathFor, verify, pointers} from '../overview/receipt.mjs';

const [input, hash] = process.argv.slice(2);
if (!input || !hash) throw Error('Usage: node intake/select.mjs <receipt.json> <expected-sha256>');
const bytes = readFileSync(resolve(input));
const doc = await verify(bytes, hash);
const index = pathFor('index');
mkdirSync(new URL('.', index), {recursive:true});
const prior = existsSync(index) ? pointers(JSON.parse(readFileSync(index, 'utf8'))) : [];
const file = pathFor(hash);
if (existsSync(file)) await verify(readFileSync(file), hash);
else writeFileSync(file, bytes, {flag:'wx'});
const next = [hash,...prior.filter(id => id!==hash)].slice(0,8);
if (prior[0]!==hash) {
  const tmp = new URL('index.tmp', index);
  writeFileSync(tmp, JSON.stringify(next)+'\n', {flag:'wx'});
  renameSync(tmp, index);
}
console.log(doc.batch, prior[0]===hash ? 'unchanged' : 'selected', hash);
