import { attack, xlm } from './attack.js';
import { lintProject } from './lint-core.js';
import { checkContract } from './rpc.js';
import { fromGitHub, kindOf, mistake, pasted, TRAP } from './source.js';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const num = (n) => n.toLocaleString('en-US');
const [mainnet, apps, testnet, forged, noirApps, noirMoves] = await Promise.all(['mainnet', 'apps', 'testnet', 'forge', 'noir-apps', 'noir-moves'].map((f) => fetch(`${f}.json`).then((r) => r.json())));

/* The sign */
const START = { h: $('#headline').textContent, p: $('#lead').textContent };
const CONTRACT = {
  exposed: ['This contract trusts BN254', 'It checks BN254 proofs itself. If someone learns to forge one, this check stops meaning anything.'],
  indirect: ['It leans on a BN254 contract', ''],
  uses: ['BN254 is in here, without proofs', 'It does BN254 arithmetic but checks no proofs with it. Look at what the numbers protect.'],
  clear: ['You are out', ''],
  unknown: ['We could not tell', ''],
};
const say = (h, p, dark) => { $('#headline').textContent = h; $('#lead').textContent = p; document.body.classList.toggle('dark', !!dark); };
const p = (...kids) => el('p', {}, ...kids);
const box = $('#cid'), btn = $('#check button'), res = $('#result'), err = $('#error');
let turn = 0;

function contract(r) {
  const [h, text] = CONTRACT[r.verdict], bad = r.verdict === 'exposed' || r.verdict === 'indirect';
  say(h, text || r.reason, bad);
  const out = [];
  if (r.archived) out.push(p('The Stellar nodes are not answering, so this is what we read on 28 December 2026.'));
  if (r.via) out.push(p(`Through ${r.via.join(', ')}`));
  if (bad) out.push(p(r.upgradeable ? 'Its code can be upgraded, so it can be moved in place.' : 'It has no upgrade call, so moving means deploying a new contract.'));
  if (r.bn254?.length) {
    const main = r.bn254.find((f) => f.includes('pairing')) ?? r.bn254[0], rest = r.bn254.filter((f) => f !== main);
    out.push(p('In its code: ', el('code', { textContent: main }), rest.length ? el('span', { title: rest.join(', '), textContent: ` and ${rest.length} more BN254 calls` }) : '', '.'));
  }
  if (r.verdict === 'clear' && r.bls12_381) out.push(p('It uses BLS12-381 instead.'));
  if (bad) out.push(p(el('a', { href: '#forge', textContent: 'See what a forged proof does to a contract like this' })));
  if (bad) out.push(p('Is it yours? Paste its GitHub link below to see which circuits can move. ', el('a', { href: '#limits', textContent: 'What does not carry over' })));
  return out;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One circuit: its verdict and the lines behind it, quoted. */
function circuit(c, src) {
  const MARK = { stop: ["Can't move yet", 'no'], movable: ['Can move', 'ok'], clear: ['No BN254 lines', 'ok'], 'already-moved': ['Already out', 'ok'] };
  const blocked = c.findings.some((f) => f.level === 'stop' && !f.undefined);
  const [mark, cls] = c.via?.length ? MARK.stop : c.verdict === 'unknown' || (c.verdict === 'stop' && !blocked) ? ['Could not tell', ''] : MARK[c.verdict];
  const seen = c.findings.filter((f) => f.level === 'stop' || c.verdict !== 'stop'), why = Object.values(Object.groupBy(seen, (f) => (f.undefined ? 'undefined' : f.why))).sort((a, b) => !!a[0].undefined - !!b[0].undefined), show = why.slice(0, 3);
  const li = el('li', {}, el('h3', {}, src.sample ? 'Example circuit' : src.pasted ? 'Your circuit' : c.template ?? (c.verdict === 'clear' || c.unread ? c.main : c.main.split('/').pop()), ' ', el('b', { className: cls, textContent: mark })));
  const quote = (f) => { const s = (src.files.get(f.file) ?? '').split('\n')[f.line - 1]?.trim() ?? ''; return s.length > 110 ? `${s.slice(0, 110)}...` : s; };
  const where = (f) => { const s = src.pasted ? `Line ${f.line}` : `${f.file.split('/').pop()} line ${f.line}`; return src.link ? el('a', { href: src.link(f.file, f.line), textContent: s }) : s; };
  for (const all of show) {
    const some = all.slice(0, 3);
    li.append(el('figure', { className: all[0].level },
      el('pre', { tabIndex: 0 }, el('code', { textContent: some.map(quote).join('\n') })),
      el('figcaption', {}, ...some.flatMap((f, i) => [i ? ', ' : '', where(f)]), all.length > 3 ? ` and ${all.length - 3} more` : '', `. ${all[0].level === 'swap' ? 'Exit254 swaps this hash for you.' : all[0].undefined ? `${src.pasted ? 'This' : 'What it calls'} is defined somewhere else${src.pasted ? '' : ', probably a package that is not in the repo'}.` : all[0].why}`),
      all[0].fix ? el('p', {}, el('b', { textContent: 'What to do: ' }), all[0].fix) : ''));
  }
  if (c.via?.length) li.append(p(`It uses ${c.via.join(', ')}, which only works on BN254.`));
  else if (c.unread?.length) li.append(p(`It imports ${c.unread.join(', ')}, which we did not read.`));
  else if (!seen.length) li.append(p(c.verdict === 'already-moved' ? 'It uses constants made for BLS12-381.' : 'Nothing in it is tied to BN254.'));
  if (why.length > show.length) li.append(p(`And ${plural(why.length - show.length, 'more reason')}.`));
  return li;
}

/** A project written in Noir. */
function noirProject(src, packs, files) {
  const stuck = packs.filter((n) => n.verdict === 'stop'), can = packs.filter((n) => n.verdict === 'movable'), unread = packs.filter((n) => n.verdict === 'unknown'), list = [...stuck, ...unread, ...can, ...packs.filter((n) => n.verdict === 'clear')].map((n) => circuit({ ...n, main: n.package === '.' ? 'This program' : n.package }, src));
  say(stuck.length && packs.length === 1 ? 'This Noir code needs a change to leave' : stuck.length ? `${stuck.length} of ${plural(packs.length, 'Noir package')} ${stuck.length === 1 ? 'needs' : 'need'} a change to leave` : unread.length ? 'We could not read all of it' : can.length ? 'This Noir code can move' : 'Nothing in this Noir code blocks it', stuck.length ? 'The marked lines only make sense on BN254. Change those, and the proof can move to the stronger curve.' : unread.length ? 'This code imports packages from other projects. Check those too, because they may only work on BN254.' : can.length ? 'Its hash was made for BN254. Exit254 swaps it for the one Stellar has on BLS12-381. Nothing else we found blocks it.' : 'Noir still proves on BN254 unless you build it another way, and that way now works on Stellar.', true);
  const out = [el('ul', { className: 'found' }, ...list.slice(0, 4))];
  if (list.length > 4) out.push(el('details', {}, el('summary', { textContent: `See ${plural(list.length - 4, 'more package')}` }), el('ul', { className: 'found' }, ...list.slice(4))));
  if (src.note) out.push(p(src.note));
  if (files) out.push(p(`${plural(files, 'Rust file')} ${files === 1 ? 'uses' : 'use'} BN254 too. The contract needs a new verifier.`));
  if (stuck.length && can.length) out.push(p(`${can.length === 1 ? 'One other package needs' : `${can.length} other packages need`} only a new hash, which Exit254 swaps for you.`));
  out.push(p(el('a', { href: '#noir', textContent: 'How Noir can leave' })));
  return out;
}

function project(src, names) {
  const { circuits: found, noir, code } = lintProject(src.disk, names), rust = code.filter((f) => f.file.endsWith('.rs')), files = new Set(rust.map((f) => f.file)).size;
  // Test helpers are not the app, unless they are most of what is there.
  const main = found.filter((c) => !/(^|\/)(tests?\/|test_|probe_)/.test(c.main)), circuits = main.length * 2 >= found.length ? main : found, tests = found.length - circuits.length;
  const elsewhere = (c) => c.verdict === 'stop' && c.findings.every((f) => f.level !== 'stop' || f.undefined);
  const all = circuits.length, n = (v) => circuits.filter((c) => c.verdict === v).length, lost = circuits.filter(elsewhere).length, stop = n('stop') - lost, can = n('movable');
  const swaps = circuits.some((c) => c.verdict === 'movable' && c.findings.some((f) => f.level === 'swap'));
  const out = [], rest = all - stop - lost, WRONG = 'would compile on the new curve without a warning and be wrong there';
  if (!all && noir.length) return noirProject(src, noir.filter((n) => !/(^|\/)tests?(\/|$)/.test(n.package)).length ? noir.filter((n) => !/(^|\/)tests?(\/|$)/.test(n.package)) : noir, files);
  if (!all) say(files ? 'No circuit, but BN254 is here' : 'No Circom circuit here', files ? 'The contract uses BN254. The circuit it checks lives somewhere else.' : 'Exit254 reads Circom and Noir circuits, and Soroban contracts. This link has none tied to BN254.', files);
  else if (lost === all) say(src.pasted ? 'Part of this is in another file' : 'We could not read all of it', src.pasted ? 'Paste a GitHub link instead and the whole project gets checked.' : 'These circuits use code that is not in the repo. Run the check on your own copy, where that code is installed.');
  else if (stop === all) say(all > 1 ? "These can't move yet" : "This can't move yet", `The marked code ${WRONG}.`, true);
  else if (stop) say(`${stop} of ${all} circuits can't move yet`, `${stop === 1 ? 'It' : 'They'} ${WRONG}.${rest ? ` We found nothing that blocks ${rest === 1 ? 'one other' : `${rest} others`}.` : ''}${lost ? ` ${lost} more ${lost === 1 ? 'uses' : 'use'} code that is not in the repo.` : ''}`, true);
  else if (lost) say(`${rest} of ${all} circuits can leave`, `The other ${lost === 1 ? 'one uses' : `${lost} use`} code that is not in the repo, so we could not tell.`);
  else if (can && can < all) say(`${can} of ${all} circuits left to move`, `${all - can === 1 ? 'The other one already uses' : `The other ${all - can} already use`} constants made for BLS12-381.`);
  else if (can) say(all > 1 ? 'These can move' : 'This can move', swaps ? 'Exit254 swaps the hash, rebuilds the circuit on BLS12-381 and rewrites the contract. Nothing we found blocks it.' : 'Nothing in the circuit is tied to BN254. Exit254 rebuilds it on BLS12-381.');
  else say('You are out', 'This already uses constants made for BLS12-381.');
  if (src.note) out.push(p(src.note));
  if (all) {
    const rank = (c) => (elsewhere(c) ? 1 : { stop: 0, movable: 2, 'already-moved': 3 }[c.verdict]), list = [...circuits].sort((a, b) => rank(a) - rank(b)).map((c) => circuit(c, src));
    out.push(el('ul', { className: 'found' }, ...list.slice(0, 4)));
    if (list.length > 4) out.push(el('details', {}, el('summary', { textContent: `See ${plural(list.length - 4, 'more circuit')}` }), el('ul', { className: 'found' }, ...list.slice(4))));
  }
  if (!src.pasted) {
    const read = (end) => [...src.files.keys()].filter((f) => f.endsWith(end)).length, bare = circuits.some((c) => c.template);
    out.push(p(`We read ${plural(read('.circom'), 'Circom file')} and ${plural(read('.rs'), 'Rust file')}.${bare ? ' No file has a "component main" line, so we started from every template nothing else uses.' : ''}${tests ? ` We left out ${plural(tests, 'test circuit')}.` : ''}`));
  }
  if (noir.length) out.push(p(`There ${noir.length === 1 ? 'is also 1 Noir package' : `are also ${noir.length} Noir packages`} here. `, el('a', { href: '#noir', textContent: 'How Noir can leave' })));
  if (files) out.push(p(`${plural(files, 'Rust file')} ${files === 1 ? 'uses' : 'use'} BN254 types or sizes. The move rewrites ${files === 1 ? 'it' : 'them'} and lists any line it leaves for you.`));
  if (can || stop) out.push(p('This page only reads the code. The move also compiles it on both curves. ', el('a', { href: '#move', textContent: 'How to move it' })));
  return out;
}

async function check(value, net) {
  const mine = ++turn;
  value = value.trim();
  res.replaceChildren(); delete res.dataset.done;
  say(START.h, START.p);
  const wrong = value ? mistake(value) : 'Paste a contract ID, a GitHub link or a circuit first.';
  err.textContent = wrong ?? '';
  if (wrong) { drawWall(); box.focus(); return; }
  btn.disabled = true; btn.textContent = 'Checking';
  const kind = kindOf(value);
  $('#lead').textContent = { contract: `Reading the contract from Stellar ${net}`, github: 'Reading the project from GitHub', code: 'Reading the circuit' }[kind];
  let out;
  try {
    if (kind === 'contract') {
      const id = value.toUpperCase();
      try { out = await checkContract(id, net); } catch (e) {
        const old = net === 'mainnet' && /reach the Stellar network/.test(e.message) && mainnet.list.find((c) => c.id === id);
        if (!old) throw e;
        out = { ...old, archived: true, reason: 'It stores the address of a contract that checks BN254 proofs.' };
      }
    } else {
      const src = kind === 'code' ? pasted(value) : await fromGitHub(value);
      out = { src, names: new Map(await (await fetch('circomlib.json')).json()) };
    }
    if (mine !== turn) return;
    out = out.src ? project(out.src, out.names) : contract(out);
    res.replaceChildren(...out);
    res.dataset.done = true;
  } catch (e) {
    if (mine !== turn) return;
    say(START.h, START.p);
    err.textContent = e instanceof TypeError ? 'Could not connect. Check your connection and try again.' : e.message;
  } finally { if (mine === turn) { btn.disabled = false; btn.textContent = 'Check it'; drawWall(); } }
}

/** The field is one line until you paste code. The network only matters for a contract. */
function fit() {
  const code = box.value.includes('\n');
  box.classList.toggle('code', code);
  box.style.height = 'auto';
  box.style.height = `${Math.min(box.scrollHeight + 4, code ? 260 : 60)}px`;
  $('#net').hidden = !/^c\w*$/i.test(box.value.trim());
}
function run(value, net = 'mainnet') {
  box.value = value;
  $(`input[name=net][value=${net}]`).checked = true;
  fit();
  $('#sign').scrollIntoView({ block: 'start' });
  check(value, net);
}
box.addEventListener('input', fit);
box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#check').requestSubmit(); } });
$('#check').addEventListener('submit', (e) => { e.preventDefault(); check(box.value, new FormData(e.target).get('net')); });
$('#tryBad').onclick = () => run(mainnet.list.find((c) => c.verdict === 'exposed').id);
$('#tryGood').onclick = () => run(testnet.apps.find((a) => a.curve === 'bls12381').contract, 'testnet');
const VAULT = apps.find((a) => a.repo === 'vwfest/agentvault');
$('#tryApp').onclick = () => run(`https://github.com/${VAULT.repo}/tree/${VAULT.commit}`);
$('#tryNoir').onclick = () => run('https://github.com/Alike001/aidshield-zk-stellar/tree/b95eb99fcc86086dfd6aa1722863904797bf0a93');
$('#tryTrap').onclick = () => run(TRAP);

/* The forged payment */
const forgeBtn = $('#forgeBtn');
$('#forgeTx').href = `https://stellar.expert/explorer/testnet/tx/${forged.apps.before.tx}`;
forgeBtn.onclick = async () => {
  forgeBtn.disabled = true; forgeBtn.textContent = 'Forging';
  delete $('#forge').dataset.done;
  await Promise.all(['before', 'after'].map(async (id) => {
    const card = $(`#${id}`), show = (state, verdict, detail) => { card.dataset.state = state; card.querySelector('.verdict').textContent = verdict; card.querySelector('.detail').textContent = detail; };
    show('busy', 'Asking Stellar', '');
    try {
      const r = await attack(forged, forged.apps[id]);
      if (r.emptied) show('paid', `Emptied`, `Someone used the published secret to empty this contract for real. When we did it, it paid out ${xlm(r.amount)} XLM.`);
      else if (r.paid) show('paid', `Pays you ${xlm(r.amount)} XLM`, `Stellar testnet accepts the forged proof. The owner allowed ${xlm(BigInt(forged.terms.limit))} XLM, to a supplier.`);
      else show('refused', 'Refused', 'The contract answers "BadProof". It has a new key on BLS12-381, and we kept no secret for it. The same forgery has nothing to work with.');
    } catch (e) { show('', 'No answer', e.message); }
  }));
  $('#forge').dataset.done = true;
  forgeBtn.disabled = false; forgeBtn.textContent = 'Forge it again';
};

/* Noir apps, moved */
const total = (k) => noirApps.reduce((n, a) => n + a[k], 0), built = noirMoves.build.filter((b) => b.result === 'compiles');
$('#noirLead').textContent = `We read ${total('programs')} Noir programs in ${noirApps.length} public Stellar apps. ${total('moves') + total('blocked')} or more are tied to BN254. In ${total('moves')} of them the only thing in the way is a hash, and Exit254 swaps it. ${built.length} of those then compile on BLS12-381.`;
$('#noirRuns tbody').append(...noirMoves.proofs.map((r) => el('tr', {}, el('th', { scope: 'row' }, el('a', { href: `https://github.com/${r.repo}/tree/${r.commit}/${r.program}`, textContent: r.repo.split('/')[1] })), el('td', { textContent: r.rule }), el('td', {}, el('a', { href: `https://stellar.expert/explorer/testnet/tx/${r.tx}`, textContent: 'accepted' })), el('td', { textContent: 'no proof' }))));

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
new ResizeObserver(() => requestAnimationFrame(drawWall)).observe(wall.parentElement);
const P = mainnet.programs;
$('#wallcap').textContent = `${num(P.exposed)} of ${num(P.total)} programs. ${P.exposedLive} of the ${num(P.exposed)} still have live code, and 26 live contracts run it. Read from Stellar's public history archive at ledger ${num(mainnet.ledger)}, 28 December 2026.`;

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
const apart = new Set(proven.map(({ a }) => a.repo)).size;
$('#appsLead').textContent = `Of ${all.length} circuits, ${count('moved')} moved, ${count('stop')} stopped at a line we can point to, and ${count('already-moved')} were already off BN254. The other ${count('broken-before')}, all in one app, did not compile here. For ${proven.length} circuits from ${apart} apps we made a real proof on the new curve and Stellar testnet accepted it.`;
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
  else saw.append('Did not compile here before the move, so there is nothing to compare.');
  const [t, cls] = LABEL[c.verdict];
  return el('tr', {},
    el('td', {}, link(`https://github.com/${a.repo}/tree/${a.commit}`, a.repo.split('/')[1]), el('small', { textContent: n > 1 ? `${n} circuits` : c.circuit.split('/').pop() })),
    el('td', {}, el('b', { className: cls, textContent: t })), saw);
}));

// index.html#<contract ID or owner/repo> opens with that check already running.
const wanted = decodeURIComponent(location.hash.slice(1));
if (/^C[A-Z2-7]{55}$/.test(wanted) || /^[\w.-]+\/[\w.-]+$/.test(wanted)) run(wanted);
