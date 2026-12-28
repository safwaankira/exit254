// The whole story on one small app. Local work first, then the two live testnet contracts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prove, verifyLocal } from './circuits.js';
import { move } from './move.js';
import { poseidon } from './poseidon.js';
import { checkContract } from './rpc.js';
import { classify } from './wasm.js';
import { attack, xlm } from './attack.js';
import { inputs } from '../examples/quiet-limit/client/quiet-limit.js';

const ROOT = path.join(import.meta.dirname, '..');

export async function demo({ green, red, amber, dim, bold }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'exit254-demo-'));
  let bad = 0;
  const step = (ok, text, note = '') => { if (!ok) bad++; console.log(`  ${ok ? green('OK  ') : red('FAIL')}  ${text}${note ? dim(`  ${note}`) : ''}`); };
  const wasm = (f) => classify(fs.readFileSync(path.join(ROOT, 'wasm', f))).verdict;
  try {
    console.log(`\n  ${bold('Quiet Limit')}: pay a supplier up to a total nobody can see.\n`);
    step(wasm('quiet_limit_bn254.wasm') === 'exposed', 'Before: the contract checks BN254 proofs');

    const r = move(path.join(ROOT, 'examples/quiet-limit'), path.join(work, 'out')), c = r.circuits[0];
    step(c.verdict === 'moved', 'Circuit rebuilt on BLS12-381', `${c.before.constraints} -> ${c.after?.constraints} constraints`);
    step(r.contracts.length === 2, 'Contract rewritten', r.contracts.map((x) => `${x.file} ${x.lines} lines`).join(', '));

    const keys = path.join(ROOT, 'examples/quiet-limit-moved/keys');
    const pay = { payee: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/testnet.json'))).payee, limit: 5000, salt: 42, amount: 4000 };
    const input = inputs(poseidon, pay);
    prove(c.after.wasm, path.join(keys, 'test.zkey'), input, work);
    step(verifyLocal(path.join(keys, 'vk.json'), work), 'New proof: 4,000 is within the hidden limit');
    let refused = false;
    try { prove(c.after.wasm, path.join(keys, 'test.zkey'), { ...input, amount: 1001, spent: 4000 }, work); } catch { refused = true; }
    step(refused, 'After that, 1,001 more is over the limit: no proof can be made');
    step(wasm('quiet_limit_bls12_381.wasm') === 'clear', 'After: no BN254 call left in the contract');

    console.log(`\n  ${bold('Live on Stellar testnet')}\n`);
    try {
      for (const a of JSON.parse(fs.readFileSync(path.join(ROOT, 'data/testnet.json'))).apps) {
        const v = (await checkContract(a.contract, 'testnet')).verdict;
        step(v === (a.curve === 'bn128' ? 'exposed' : 'clear'), `${a.curve === 'bn128' ? 'before' : 'after '}  ${a.contract}  ${v}`);
        console.log(dim(`        paid in https://stellar.expert/explorer/testnet/tx/${a.pay}`));
      }
      const forged = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/forge.json')));
      const [old, moved] = [await attack(forged, forged.apps.before), await attack(forged, forged.apps.after)];
      step(old.paid, old.emptied ? 'The BN254 contract was already emptied for real, with its published secret' : `A forged proof takes ${xlm(old.amount)} XLM from a BN254 contract that allowed ${xlm(BigInt(forged.terms.limit))}`, 'simulated, with a test key whose secret we published');
      step(!moved.paid, 'The moved contract refuses the same forgery');
    } catch (e) { console.log(`  ${amber('SKIP')}  Could not reach testnet: ${e.message}`); }
    console.log(bad ? `\n  ${red(`${bad} step(s) failed.`)}\n` : `\n  ${green('Out.')} Try it on your own project: exit254 check <folder>\n`);
    process.exitCode = bad ? 1 : 0;
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
