// Moves AgentVault with Exit254 and lays the result over a copy of the app. Called by run.sh.
import fs from 'node:fs';
import path from 'node:path';
import { move } from '../../src/move.js';
import { testSetup } from '../../src/circuits.js';

const [before, after] = process.argv.slice(2);
const out = `${after}-exit254`;
const { circuits: [c], contracts } = move(before, out);
if (c.verdict !== 'moved') throw new Error(`Circuit was not moved: ${c.verdict}`);
const { zkey, vk } = testSetup(c.after.r1cs, c.after.constraints, 'bls12381', c.dir);

fs.cpSync(before, after, { recursive: true, filter: (f) => !/\/(node_modules|target|\.git)(\/|$)/.test(f) });
fs.cpSync(path.join(out, 'project'), after, { recursive: true });
for (const dir of ['circuits/bid-validity/artifacts', 'packages/zk-bid-proof/artifacts']) {
  fs.copyFileSync(c.after.wasm, path.join(after, dir, 'bid_validity.wasm'));
  fs.copyFileSync(zkey, path.join(after, dir, 'bid_validity.zkey'));
  fs.copyFileSync(vk, path.join(after, dir, 'verification_key.json'));
}
console.log(`circuit: ${c.before.constraints} -> ${c.after.constraints} constraints`);
for (const f of contracts) console.log(`contract: ${f.file}, ${f.lines} lines rewritten, ${f.left.length} listed for a look`);
