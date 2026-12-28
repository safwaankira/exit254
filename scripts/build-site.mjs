// site/ + data/ -> docs/, which GitHub Pages serves. The page runs the same checker code as the CLI.
import fs from 'node:fs';
import path from 'node:path';
import { circomlibNames } from '../src/lint.js';
const at = (...p) => path.join(import.meta.dirname, '..', ...p);
fs.rmSync(at('docs'), { recursive: true, force: true });
fs.cpSync(at('site'), at('docs'), { recursive: true });
for (const f of ['wasm.js', 'rpc.js', 'lint-core.js', 'curve.js', 'simulate.js', 'attack.js']) fs.copyFileSync(at('src', f), at('docs', f));
for (const f of ['apps', 'testnet', 'forge', 'noir-apps', 'noir-moves']) fs.copyFileSync(at('data', `${f}.json`), at('docs', `${f}.json`));
const m = JSON.parse(fs.readFileSync(at('data/mainnet.json')));
m.exposedAt = fs.readFileSync(at('data/programs.csv'), 'utf8').trim().split('\n').slice(1).flatMap((l, i) => (l.split(',')[2] === 'exposed' ? [i] : []));
if (m.exposedAt.length !== m.programs.exposed) throw new Error('programs.csv and mainnet.json disagree');
fs.writeFileSync(at('docs/mainnet.json'), JSON.stringify(m));
fs.writeFileSync(at('docs/circomlib.json'), JSON.stringify([...circomlibNames()]));
fs.writeFileSync(at('docs/.nojekyll'), '');
