// move: rebuild a project on BLS12-381, or refuse.
import fs from 'node:fs';
import path from 'node:path';
import { compile, copyCircuits, prove, testSetup, verifyLocal } from './circuits.js';
import { lintRepo } from './lint.js';
import { moveContracts } from './rust.js';

export function move(root, out, { onCircuit = () => {} } = {}) {
  root = path.resolve(root);
  out = path.resolve(out);
  if (out === root || root.startsWith(out + path.sep)) throw new Error('Pick an output folder that is not the project itself.');
  const report = lintRepo(root);
  copyCircuits(root, path.join(out, 'project'));
  for (const c of report.circuits) {
    const name = path.basename(c.main, '.circom');
    const file = path.join(out, 'project', c.main), dir = path.join(out, 'build', c.main.replace(/\.circom$/, ''));
    c.name = name;
    c.dir = dir;
    if (c.verdict === 'movable') {
      c.before = compile(file, 'bn128', path.join(dir, 'before'));
      c.after = compile(file, 'bls12381', path.join(dir, 'after'));
      if (!c.after.ok) c.verdict = c.before.ok ? 'failed' : 'broken-before';
      else c.verdict = 'moved';
    }
    onCircuit(c);
  }
  report.contracts = moveContracts(root, path.join(out, 'project'));
  report.out = out;
  return report;
}

/** Full local proof on the new curve with a throwaway setup. */
export function proveMoved(circuit, input) {
  const { zkey, vk } = testSetup(circuit.after.r1cs, circuit.after.constraints, 'bls12381', circuit.dir);
  const r = prove(circuit.after.wasm, zkey, input, circuit.dir);
  return { ...r, vk: JSON.parse(fs.readFileSync(vk)), valid: verifyLocal(vk, circuit.dir) };
}
