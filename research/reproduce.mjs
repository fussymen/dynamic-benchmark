// Run from the main repo or set DB_PORTAL_SOURCE to the public bundle path in Atlas.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {digest, project} from './snapshot.mjs';
import {report, serialize} from './record.mjs';

const file = process.env.DB_PORTAL_SOURCE || new URL('../data/static_bundle.json', import.meta.url);
const bytes = readFileSync(file);
if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error('Unexpected archive');
const data = project(JSON.parse(bytes));
process.stdout.write(serialize(report(data, process.argv[2] || '202407')));
