import { checkContract } from './rpc.js';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const num = (n) => n.toLocaleString('en-US');
const [mainnet, apps, testnet] = await Promise.all(['mainnet', 'apps', 'testnet'].map((f) => fetch(`${f}.json`).then((r) => r.json())));

/* The sign */
const START = { h: $('#headline').textContent, p: $('#lead').textContent };
const SAYS = {
  exposed: ['This contract trusts BN254', 'It checks BN254 proofs itself. If someone learns to forge one, this check stops meaning anything.'],
  indirect: ['It leans on a BN254 contract', 'Its own code is clear, but it stores the address of a contract that checks BN254 proofs.'],
  uses: ['BN254 is in here, without proofs', 'It does BN254 arithmetic but checks no proofs with it. Look at what the numbers protect.'],
  clear: ['You are out', 'No BN254 call in its code, or in any contract it stores.'],
  unknown: ['We could not tell', ''],
};
let turn = 0;

async function check(id, net) {
  const mine = ++turn, btn = $('#check button'), res = $('#result');
  id = id.trim().toUpperCase();
  res.replaceChildren();
  document.body.classList.remove('dark');
  if (!id) { [$('#headline').textContent, $('#lead').textContent] = [START.h, START.p]; res.append(el('p', { textContent: 'Paste a contract ID first. It starts with C and has 56 characters.' })); $('#cid').focus(); return; }
  btn.disabled = true; btn.textContent = 'Checking';
  try {
    const r = await checkContract(id, net);
    if (mine !== turn) return;
    const [h, p] = SAYS[r.verdict];
    $('#headline').textContent = h;
    $('#lead').textContent = r.verdict === 'unknown' ? r.reason : p;
    document.body.classList.toggle('dark', r.verdict === 'exposed' || r.verdict === 'indirect');
    if (r.via) res.append(el('p', { textContent: `Through ${r.via.join(', ')}` }));
    if (r.bn254?.length) res.append(el('p', {}, `It calls ${r.bn254.join(', ')}.`));
    if (r.verdict === 'exposed' || r.verdict === 'indirect') res.append(el('p', { textContent: r.upgradeable ? 'Its code can be upgraded, so it can be moved in place.' : 'It has no upgrade call, so moving means deploying a new contract.' }));
    if (r.verdict === 'clear' && r.bls12_381) res.append(el('p', { textContent: 'It uses BLS12-381 instead.' }));
  } catch (e) {
    if (mine !== turn) return;
    [$('#headline').textContent, $('#lead').textContent] = [START.h, START.p];
    res.append(el('p', { textContent: e instanceof TypeError ? 'Could not reach the Stellar network. Check your connection and try again.' : e.message }));
  } finally { if (mine === turn) { btn.disabled = false; btn.textContent = 'Check contract'; drawWall(); } }
}
function run(id, net) {
  $('#cid').value = id;
  $(`input[name=net][value=${net}]`).checked = true;
  $('#sign').scrollIntoView({ block: 'nearest' });
  check(id, net);
}
$('#check').addEventListener('submit', (e) => { e.preventDefault(); check($('#cid').value, new FormData(e.target).get('net')); });
$('#tryBad').onclick = () => run(mainnet.list.find((c) => c.verdict === 'exposed').id, 'mainnet');
$('#tryGood').onclick = () => run(testnet.apps.find((a) => a.curve === 'bls12381').contract, 'testnet');

/* The wall: 6,650 programs */
const wall = $('#wall'), bits = mainnet.exposedAt;
function drawWall() {
  const css = getComputedStyle(document.body), w = wall.clientWidth, dpr = devicePixelRatio || 1, total = mainnet.programs.total;
  const cell = Math.max(5, Math.sqrt((w * Math.min(300, w * .8)) / total)), cols = Math.floor(w / cell), rows = Math.ceil(total / cols), hit = new Set(bits);
  wall.width = w * dpr; wall.height = rows * cell * dpr; wall.style.height = `${rows * cell}px`;
  const g = wall.getContext('2d');
  g.scale(dpr, dpr);
  for (const pass of [false, true]) {
    g.fillStyle = css.getPropertyValue(pass ? '--hit' : '--cell');
    for (let i = 0; i < total; i++) if (hit.has(i) === pass) g.fillRect((i % cols) * cell, Math.floor(i / cols) * cell, cell - 1, cell - 1);
  }
}
new ResizeObserver(drawWall).observe(wall.parentElement);
const P = mainnet.programs;
$('#wallcap').textContent = `${num(P.exposed)} of ${num(P.total)} programs, ${P.exposedLive} of them still live. Read from Stellar's public history archive at ledger ${num(mainnet.ledger)}, 28 December 2026.`;

const FINDING = { exposed: 'Checks BN254 proofs', indirect: 'Stores one that does' };
$('#contracts tbody').append(...mainnet.list.map((c) => el('tr', {},
  el('td', {}, el('button', { type: 'button', className: 'link', textContent: c.id, ariaLabel: `Check ${c.id}`, onclick: () => run(c.id, 'mainnet') })),
  el('td', { textContent: FINDING[c.verdict] }),
  el('td', { textContent: c.upgradeable ? 'Yes' : 'No upgrade call' }))));

/* 12 apps */
const gh = (a, f, line) => `https://github.com/${a.repo}/blob/${a.commit}/${f}${line ? `#L${line}` : ''}`;
const link = (href, textContent) => el('a', { href, textContent });
const all = apps.flatMap((a) => a.circuits.map((c) => ({ a, c })));
const count = (v) => all.filter(({ c }) => c.verdict === v).length, proven = all.filter(({ c }) => c.proof);
$('#appsLead').textContent = `Of ${all.length} circuits, ${count('moved')} moved, ${count('stop')} were stopped for a reason we can point to, and ${count('already-moved')} were already off BN254.${count('broken-before') ? ` ${count('broken-before')} would not compile as published.` : ''} For ${proven.length} we also made a real proof on the new curve and had Stellar testnet accept it.`;
const ORDER = { moved: 0, stop: 1, 'already-moved': 2, 'broken-before': 3 };
const LABEL = { moved: ['Moved', 'ok'], stop: ['Stopped', 'no'], 'already-moved': ['Already out', 'ok'], 'broken-before': ['Not tested', ''] };
const groups = [];
for (const { a, c } of [...all].sort((x, y) => ORDER[x.c.verdict] - ORDER[y.c.verdict] || !!y.c.proof - !!x.c.proof)) {
  // Circuits of one app that stop at the same line are one story.
  // So are the ones we only compiled.
  const key = c.proof ? `${a.repo}/${c.circuit}` : c.verdict === 'moved' ? `${a.repo}/compiled` : `${a.repo}/${c.verdict}/${c.stops?.[0].file}:${c.stops?.[0].line}`;
  const g = groups.find((x) => x.key === key);
  if (g) { g.n++; if (c.after > g.c.after) g.c = c; } else groups.push({ key, a, c, n: 1 });
}
$('#apps tbody').append(...groups.map(({ a, c, n }) => {
  const saw = el('td');
  if (c.verdict === 'moved') {
    if (c.proof) { saw.append(`${c.rule}. A valid proof passed${c.refusesBad ? ' and a dishonest one could not be made' : ''}.`); if (c.tx) saw.append(' ', link(`https://stellar.expert/explorer/testnet/tx/${c.tx}`, 'Testnet transaction')); }
    else saw.append(`${n > 1 ? 'Compile' : 'Compiles'} on both curves.${n > 1 ? ' The largest goes' : ' It goes'} from ${num(c.before)} to ${num(c.after)} constraints.`);
  } else if (c.verdict === 'stop') {
    const s = c.stops[0];
    saw.append(`${s.what} at `, link(gh(a, s.file, s.line), `${s.file.split('/').pop()} line ${s.line}`));
  } else if (c.verdict === 'already-moved') saw.append('Already uses constants made for a 255-bit field.');
  else saw.append('Does not compile as published, so there is nothing to compare.');
  const [t, cls] = LABEL[c.verdict];
  return el('tr', {},
    el('td', {}, link(`https://github.com/${a.repo}`, a.repo.split('/')[1]), el('small', { textContent: n > 1 ? `${n} circuits` : c.circuit.split('/').pop() })),
    el('td', {}, el('b', { className: cls, textContent: t })), saw);
}));
