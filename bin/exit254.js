#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { classify } from '../src/wasm.js';

const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (c) => (s) => (tty ? `\x1b[${c}m${s}\x1b[0m` : s);
const green = paint('1;32'), red = paint('1;31'), amber = paint('1;33'), dim = paint('2'), bold = paint('1');

const HELP = `
${green('EXIT254')}  Get a Stellar ZK app off BN254.

  exit254 check <contract ID>       is this live contract exposed?   [--testnet]
  exit254 check <file.wasm>         is this build exposed?
  exit254 check <project folder>    which lines are tied to BN254? A .circom or .nr file works too
  exit254 move  <project folder>    rebuild it on BLS12-381          [--out DIR]
                                    [--circuit NAME --input FILE]    prove it too
  exit254 noir  <folder>            get a Noir proof onto Stellar without BN254   [--out DIR]
  exit254 forge                     forge a payment on two testnet contracts, before and after
  exit254 hash  <n> [n ...]         Poseidon on BLS12-381
  exit254 demo                      the whole thing on a small app, about a minute

  Add --json to check for machine-readable output.
  check exits with 0 clear, 1 needs work, 2 could not tell.
`;

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args.splice(i, 1) && true; };
const option = (n) => { const i = args.indexOf(`--${n}`); if (i < 0) return; const v = args[i + 1]; if (!v || v.startsWith('--')) throw new Error(`--${n} needs a value.`); args.splice(i, 2); return v; };

const SIGN = {
  exposed: () => red('EXPOSED '), indirect: () => amber('INDIRECT'), uses: () => amber('USES IT '),
  clear: () => green('CLEAR   '), unknown: () => amber('UNKNOWN '),
  movable: () => green('CAN MOVE'), moved: () => green('MOVED   '), 'already-moved': () => green('ALREADY '),
  stop: () => red('STOP    '), failed: () => red('FAILED  '), 'broken-before': () => amber('BROKEN  '),
};

function printContract(r) {
  console.log(`\n  ${SIGN[r.verdict]()}  ${r.id ?? r.file}`);
  console.log(`            ${r.reason}`);
  if (r.via) for (const v of r.via) console.log(`            via ${v}`);
  if (r.bn254?.length) console.log(dim(`            calls ${r.bn254.join(', ')}`));
  if (r.upgradeable !== undefined && r.verdict !== 'clear') console.log(dim(`            ${r.upgradeable ? 'Its code can be upgraded, so it can be moved in place.' : 'No upgrade call in its code, so moving means a new deployment.'}`));
  console.log();
}

function printFindings(list, level, title, color) {
  const f = list.filter((x) => x.level === level);
  if (!f.length) return;
  console.log(`\n  ${color(title)}`);
  const seen = new Set();
  for (const x of f) {
    const k = `${x.file}:${x.line}:${x.what}`;
    if (seen.has(k)) continue;
    seen.add(k);
    console.log(`    ${bold(`${x.file}:${x.line}`)}  ${x.what}${x.lines > 1 ? dim(` and ${x.lines - 1} more line${x.lines > 2 ? 's' : ''}`) : ''}`);
    console.log(dim(`      ${x.why}`));
    if (x.fix) console.log(`      ${x.fix}`);
  }
}

const row = (c) => `  ${SIGN[c.verdict]()}  ${c.main}${c.template ? ` (${c.template})` : ''}`;

async function check() {
  const json = flag('json'), net = flag('testnet') ? 'testnet' : 'mainnet', what = args[1];
  if (!what) throw new Error('Give a contract ID, a .wasm file or a project folder.');
  let r, code;
  if (/^C[A-Z2-7]{55}$/.test(what)) {
    const { checkContract } = await import('../src/rpc.js');
    r = await checkContract(what, net);
    if (!json) printContract(r);
  } else if (!fs.existsSync(what)) throw new Error(`"${what}" is not a contract ID, a file or a folder here.`);
  else if (fs.statSync(what).isFile() && !/\.(circom|nr)$/.test(what)) {
    r = { file: what, ...classify(fs.readFileSync(what)) };
    r.reason = { exposed: 'It checks BN254 proofs.', uses: 'It does BN254 arithmetic but checks no proofs with it.', clear: 'No BN254 call in this file. Contracts it calls are not checked.' }[r.verdict];
    if (!json) printContract(r);
  } else {
    const { lintRepo } = await import('../src/lint.js');
    r = lintRepo(what);
    const all = r.circuits.flatMap((c) => c.findings);
    const noir = r.noir.flatMap((p) => p.findings);
    // Noir proves on BN254 unless it is built another way, so a Noir program is never clear by itself.
    code = r.circuits.some((c) => c.verdict !== 'already-moved') || r.noir.length || r.code.length ? 1 : 0;
    if (!json) {
      console.log();
      if (!r.circuits.length && !r.noir.length) console.log('  No Circom or Noir circuits found.');
      for (const c of r.circuits) console.log(row(c));
      for (const p of r.noir) console.log(`  ${{ stop: SIGN.stop, unknown: SIGN.unknown, movable: SIGN.movable, clear: () => green('NO BN254') }[p.verdict]()}  ${p.package} (Noir)${p.via.length ? dim(`  uses ${p.via.join(', ')}`) : p.verdict === 'unknown' ? dim(`  imports ${p.unread.join(', ')}, which is not in this project`) : ''}`);
      printFindings(noir, 'stop', 'Noir code that only works on BN254', red);
      printFindings(noir, 'swap', 'Noir code Exit254 changes for you', green);
      printFindings(noir, 'look', 'Noir code to check yourself', amber);
      if (r.noir.length) console.log(dim('\n  Noir proves on BN254 unless you build it another way. See "Noir" in the README.'));
      printFindings(all, 'stop', 'Fix these by hand first', red);
      printFindings(all, 'look', 'Check these yourself', amber);
      printFindings(all, 'swap', 'Exit254 changes these for you', green);
      printFindings(r.code, 'todo', 'Code around the circuit', amber);
      if (!r.circuits.length && !r.noir.length && !r.code.length) console.log(`  ${green('Nothing here is tied to BN254.')}`);
      console.log();
    }
  }
  if (json) console.log(JSON.stringify(r, null, 2));
  process.exitCode = code ?? { clear: 0, unknown: 2 }[r.verdict] ?? 1;
}

async function moveCmd() {
  const out = option('out') ?? 'exit254-out', name = option('circuit'), input = option('input'), root = args[1];
  if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('Give a project folder.');
  if (input && !name) throw new Error('--input needs --circuit NAME.');
  const { move, proveMoved } = await import('../src/move.js');
  console.log();
  const r = move(root, out, {
    onCircuit: (c) => {
      console.log(row(c));
      if (c.verdict === 'moved') console.log(dim(`            ${c.before.constraints ?? '?'} -> ${c.after.constraints} constraints`));
      if (c.verdict === 'failed') console.log(dim(`            ${c.after.error}`));
      if (c.verdict === 'broken-before') console.log(dim(`            Does not compile as it is today: ${c.before.error}`));
    },
  });
  printFindings(r.circuits.flatMap((c) => c.findings), 'stop', 'Not moved. Fix these by hand first', red);
  printFindings(r.circuits.flatMap((c) => c.findings), 'look', 'Check these yourself', amber);
  for (const p of r.noir) console.log(`  ${{ stop: SIGN.stop, unknown: SIGN.unknown, movable: SIGN.moved, clear: () => green('NO BN254') }[p.verdict]()}  ${p.package} (Noir)`);
  const noir = r.noir.flatMap((p) => p.findings);
  printFindings(noir, 'stop', 'Noir code to fix by hand', red);
  printFindings(noir, 'look', 'Noir code to check yourself', amber);
  if (r.noirFiles.length) {
    console.log(`\n  ${green('Noir files rewritten')}`);
    for (const f of r.noirFiles) console.log(`    ${f.file}  ${dim(`${f.lines} line${f.lines === 1 ? '' : 's'}`)}`);
    console.log(dim('    Build them with nbls, then run exit254 noir on its output. See "Noir" in the README.'));
  }
  if (r.contracts.honk) console.log(`\n  ${amber('Left as it was')}\n    ${r.contracts.honk.length} Rust file${r.contracts.honk.length === 1 ? ' checks' : 's check'} UltraHonk or RISC Zero proofs, which only exist on BN254. A moved Noir app needs the Groth16 verifier in contracts/verifier.`);
  if (r.contracts.length) {
    console.log(`\n  ${green('Contract files rewritten')}`);
    for (const c of r.contracts) {
      console.log(`    ${c.file}  ${dim(`${c.lines} lines`)}`);
      for (const l of c.left.slice(0, 5)) console.log(`      ${amber('look')} line ${l.line} ${l.why}`);
      if (c.left.length > 5) console.log(dim(`      and ${c.left.length - 5} more`));
    }
  }
  if (name) {
    const c = r.circuits.find((x) => x.name === name || x.main === name);
    if (!c || c.verdict !== 'moved') throw new Error(`Circuit "${name}" was not moved.`);
    if (input) {
      console.log(dim('\n  Making a throwaway test setup. The first run on a big circuit takes minutes.'));
      const p = proveMoved(c, JSON.parse(fs.readFileSync(input)));
      console.log(`  ${p.valid ? green('PROOF OK') : red('PROOF BAD')}  ${path.relative('.', c.dir)}/proof.json`);
      if (!p.valid) process.exitCode = 1;
    }
  }
  console.log(`\n  Result in ${bold(path.relative('.', r.out) || r.out)}/project`);
  console.log(`  ${amber('Before real use:')} run a real trusted setup, start a fresh Merkle tree
  (old hashes don't carry over), swap circomlibjs in your client, get a review.\n`);
  if (r.circuits.some((c) => c.verdict === 'stop' || c.verdict === 'failed') || r.noir.some((p) => p.verdict === 'stop' || p.verdict === 'unknown')) process.exitCode = 1;
}

async function noirCmd() {
  const out = option('out') ?? 'exit254-noir', dir = args[1], need = ['vk.json', 'proof.json'];
  if (!dir || !need.every((f) => fs.existsSync(path.join(dir, f)))) throw new Error('Give the folder where nbls wrote vk.json and proof.json. See "Noir" in the README.');
  const [vk, proof] = need.map((f) => JSON.parse(fs.readFileSync(path.join(dir, f))));
  const { keyFromNbls, proofFromNbls, forSnarkjs } = await import('../src/noir.js'), { verifyLocal } = await import('../src/circuits.js');
  const key = keyFromNbls(vk), p = proofFromNbls(proof), check = path.join(out, 'snarkjs'), file = (d, f, o) => fs.writeFileSync(path.join(d, f), `${JSON.stringify(o, null, 1)}\n`);
  fs.mkdirSync(check, { recursive: true });
  file(out, 'vk.json', key); file(out, 'proof.json', p.proof); file(out, 'signals.json', p.signals);
  const s = forSnarkjs(key, p);
  file(check, 'vk.json', s.vk); file(check, 'proof.json', s.proof); file(check, 'public.json', s.public);
  const ok = verifyLocal(path.join(check, 'vk.json'), check), wasm = path.join(out, 'verifier.wasm');
  fs.copyFileSync(path.join(import.meta.dirname, '..', 'wasm', 'exit254_verifier.wasm'), wasm);
  console.log(`\n  ${ok ? green('PROOF OK') : red('PROOF BAD')}  ${p.signals.length} public input${p.signals.length === 1 ? '' : 's'}, checked by snarkjs in Stellar's byte order`);
  if (!ok) { process.exitCode = 1; return; }
  console.log(`\n  Deploy the verifier with this key, then check the proof on Stellar:

  stellar contract deploy --wasm ${wasm} --source YOU --network testnet -- --vk-file-path ${out}/vk.json
  stellar contract invoke --id CONTRACT --source YOU --network testnet -- verify --proof-file-path ${out}/proof.json --signals-file-path ${out}/signals.json

  ${amber('Before real use:')} the key must come from a real trusted setup, and nbls is experimental.\n`);
}

try {
  const cmd = args[0];
  if (cmd === 'check') await check();
  else if (cmd === 'move') await moveCmd();
  else if (cmd === 'noir') await noirCmd();
  else if (cmd === 'forge') {
    const { attack, xlm } = await import('../src/attack.js');
    const demo = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'data', 'forge.json')));
    console.log(`\n  The owner allowed a supplier ${xlm(BigInt(demo.terms.limit))} XLM. A thief asks for everything, with a forged proof.\n`);
    for (const [name, app] of Object.entries(demo.apps)) {
      const r = await attack(demo, app);
      console.log(`  ${r.paid ? red('PAID   ') : green('REFUSED')}  ${name === 'before' ? 'BN254    ' : 'BLS12-381'}  ${r.emptied ? 'someone already emptied it for real' : r.paid ? `${xlm(r.amount)} XLM to the thief` : 'error 2, BadProof'}`);
      console.log(dim(`                      ${app.contract}`));
    }
    console.log(dim('\n  Simulated on Stellar testnet, nothing was sent. We cannot break BN254: this test key\'s secret is\n  published in data/forge.json, to stand in for one an attacker had worked out.\n'));
  } else if (cmd === 'hash') {
    const { poseidon } = await import('../src/poseidon.js');
    if (args.length < 2) throw new Error('Give at least one number.');
    console.log(poseidon(args.slice(1).map((x) => BigInt(x))).toString());
  } else if (cmd === 'demo') await (await import('../src/demo.js')).demo({ green, red, amber, dim, bold });
  else { console.log(HELP); if (cmd && !/^(-h|--help|help)$/.test(cmd)) process.exitCode = 1; }
} catch (e) {
  console.error(`\n  ${red('Error')}  ${e.message}\n`);
  process.exitCode = 2;
}
