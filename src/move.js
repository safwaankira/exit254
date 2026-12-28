// move: rebuild a project on BLS12-381, or refuse.
import fs from 'node:fs';
import path from 'node:path';
import { compile, copyCircuits, prove, testSetup, verifyLocal } from './circuits.js';
import { lintRepo } from './lint.js';
import { moveNoir } from './noir-move.js';
import { moveContracts } from './rust.js';

export function move(root, out, { onCircuit = () => {} } = {}) {
  root = path.resolve(root);
  out = path.resolve(out);
  if (out === root || root.startsWith(out + path.sep)) throw new Error('Pick an output folder that is not the project itself.');
  const report = lintRepo(root);
  if (report.circuits.some((c) => c.template) && !report.noir.length) throw new Error('No circuit here has a "component main" line. If a tool adds it, run that tool first, then move its output.');
  copyCircuits(root, path.join(out, 'build', 'original'));
  copyCircuits(root, path.join(out, 'project'), { moved: true });
  for (const c of report.circuits.filter((x) => !x.template)) {
    const name = path.basename(c.main, '.circom');
    const dir = path.join(out, 'build', c.main.replace(/\.circom$/, ''));
    c.name = name;
    c.dir = dir;
    if (c.verdict === 'movable') {
      c.before = compile(path.join(out, 'build', 'original', c.main), 'bn128', path.join(dir, 'before'));
      c.after = compile(path.join(out, 'project', c.main), 'bls12381', path.join(dir, 'after'));
      if (!c.after.ok) c.verdict = c.before.ok ? 'failed' : 'broken-before';
      else if (c.before.ok && c.findings.some((f) => f.level === 'swap') && c.before.constraints === c.after.constraints) {
        // The two Poseidon sets never compile to the same size, so equal means the old one is still in there.
        c.verdict = 'failed';
        c.after.error = 'The circuit did not change size, so the old hash may still be inside.';
      } else c.verdict = 'moved';
    }
    onCircuit(c);
  }
  report.noirFiles = moveNoir(root, path.join(out, 'project'), report.noir);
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
