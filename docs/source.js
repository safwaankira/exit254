// Turns what someone pasted into something the linter can read: a circuit, or a public GitHub project.
import { beside, blocks, strip } from './lint-core.js';

const REPO = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(tree|blob)\/([^/\s]+)(?:\/([^\s?#]+))?)?\/?(?:[?#]\S*)?$/;
const SHORT = /^([\w.-]+)\/([\w.-]+)$/;

/** Things people paste by mistake, each with its own answer. */
export function mistake(text) {
  if (/^0x[0-9a-fA-F]+$/.test(text)) return 'That is an Ethereum-style address. A Stellar contract ID starts with C and has 56 characters.';
  if (/^G[A-Z2-7]{55}$/.test(text)) return 'That is a Stellar account, which has no code to check. A contract ID starts with C.';
  if (kindOf(text) === 'contract' && !/^C[A-Z2-7]{55}$/i.test(text)) return 'A contract ID starts with C and has 56 characters. You can also paste a GitHub link or a circuit.';
}

export function kindOf(text) {
  if (REPO.test(text) || SHORT.test(text)) return 'github';
  return /[\n;{]/.test(text) ? 'code' : 'contract';
}

const disk = (files) => ({
  root: '',
  list: (endings) => [...files.keys()].filter((f) => endings.some((e) => f.endsWith(e))),
  read: (f) => files.get(f),
  exists: (f) => files.has(f),
});

const isNoir = (text) => !/\b(template|component|pragma\s+circom)\b/.test(strip(text)) && /\bfn\s+\w+|\bstd::|\buse\s+\w+::/.test(strip(text));

export function pasted(text) {
  let note;
  if (isNoir(text)) {
    const files = new Map([['Nargo.toml', '[package]\nname = "pasted"\n'], ['src/main.nr', text]]);
    return { files, disk: disk(files), pasted: true };
  }
  const sample = text === TRAP;
  if (!/^\s*component\s+main\b/m.test(strip(text))) {
    const last = blocks(strip(text)).at(-1);
    if (!last) throw new Error('That does not look like Circom or Noir code. Paste a circuit, a GitHub link or a contract ID.');
    note = `There is no "component main" here, so this checks the last template, ${last.name}.`;
    text += `\ncomponent main = ${last.name}();`;
  }
  const files = new Map([['circuit.circom', text]]);
  return { files, disk: disk(files), pasted: true, sample, note };
}

const LIMIT = 200;
const OUT = 'run the command below on your own copy';

/** The two apps behind the example buttons, at fixed commits, so those buttons never wait for GitHub's file list. */
const EXAMPLES = {
  'vwfest/agentvault/f4a093668e0d6c6923d6f9c16e9993139525f0fd': 'circuits/bid-validity/bid_validity.circom contracts/agent-vault/src/groth16.rs contracts/agent-vault/src/lib.rs contracts/agent-vault/src/test.rs contracts/agent-vault/src/vk.rs contracts/mldsa-account/src/lib.rs contracts/mldsa-account/src/test.rs contracts/test-usdc/src/lib.rs contracts/test-usdc/src/test.rs',
  'Alike001/aidshield-zk-stellar/b95eb99fcc86086dfd6aa1722863904797bf0a93': 'circuits/aidshield/Nargo.toml circuits/aidshield/src/main.nr contracts/aidshield_contract/src/lib.rs contracts/aidshield_verifier/src/lib.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/debug.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/ec.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/field.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/hash.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/lib.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/relations.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/shplemini.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/sumcheck.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/transcript.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/types.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/utils.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/src/verifier.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/tests/negative_tests.rs contracts/aidshield_verifier/vendor/ultrahonk-soroban-verifier/tests/verifier_test.rs',
};

/** A request that never answers counts as one that failed. */
const get = (url) => fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => ({ ok: false, status: 0 }));

/** File list from GitHub, or from the jsDelivr mirror once GitHub's hourly limit for this address is used up. */
async function listFiles(owner, repo, ref) {
  const known = EXAMPLES[`${owner}/${repo}/${ref}`];
  if (known) return { ref, files: known.split(' ').map((path) => ({ path, size: 0 })) };
  const r = await get(`https://api.github.com/repos/${owner}/${repo}/git/trees/${ref}?recursive=1`);
  if (r.status === 404) throw new Error(`GitHub has no public project at that link. Check the spelling, or ${OUT}.`);
  if (r.ok) {
    const { tree, truncated } = await r.json();
    return { ref, truncated, files: tree.filter((f) => f.type === 'blob').map(({ path, size }) => ({ path, size })) };
  }
  if (r.status && r.status !== 403 && r.status !== 429) throw new Error(`GitHub answered ${r.status}. Try again in a minute.`);
  for (const at of ref === 'HEAD' ? ['main', 'master'] : [ref]) {
    const m = await get(`https://data.jsdelivr.com/v1/packages/gh/${owner}/${repo}@${at}?structure=flat`);
    if (m.ok) return { ref: at, files: (await m.json()).files.map(({ name, size }) => ({ path: name.slice(1), size })) };
  }
  if (!r.status) throw new Error('GitHub did not answer. Check your connection and try again.');
  throw new Error(`GitHub allows 60 lookups an hour from one address, and yours are used up. Wait a bit, or ${OUT}.`);
}

/** Reads only the circuits, Noir programs and Rust files of a public repo. No key, no server of ours. */
export async function fromGitHub(text) {
  const [, owner, repo, , asked = 'HEAD', part = ''] = text.match(REPO) ?? [...text.match(SHORT)];
  let sub = part.replace(/\/$/, '');
  const inPart = (f) => !sub || f === sub || f.startsWith(`${sub}/`);
  const { ref, truncated, files: all } = await listFiles(owner, repo, asked);
  if (!all.some((f) => inPart(f.path))) throw new Error('That project has no such file or folder. Check the link.');
  // A link into a Noir package means the whole package.
  const homes = all.filter((f) => /(^|\/)Nargo\.toml$/.test(f.path)).map((f) => f.path.slice(0, -11)).filter((h) => !h || sub === h || sub.startsWith(`${h}/`)).sort((a, b) => b.length - a.length);
  if (sub && homes.length && all.some((f) => f.path.endsWith('.nr') && inPart(f.path)) && !all.some((f) => f.path.endsWith('Nargo.toml') && inPart(f.path))) sub = homes[0];
  const want = all.filter((f) => /(\.(circom|rs|nr)|Nargo\.toml)$/.test(f.path) && f.size < 2_000_000 && !/(^|\/)(node_modules|target|dist|build)\//.test(f.path))
    .sort((a, b) => a.path.endsWith('.rs') - b.path.endsWith('.rs'));
  const files = new Map(), read = async (path) => {
    const at = path.split('/').map(encodeURIComponent).join('/');
    let body, last;
    // GitHub first, then the jsDelivr mirror of the same commit. A HEAD link has no fixed commit to ask the mirror for.
    for (const url of [`https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${at}`, ref !== 'HEAD' && `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${ref}/${at}`]) {
      if (body !== undefined || !url) continue;
      const f = await get(url);
      if (f.ok) body = await f.text().catch(() => undefined); else last ??= f.status;
    }
    if (body === undefined) throw new Error(last ? `GitHub answered ${last} for ${path}. Try again in a minute.` : 'GitHub did not answer. Check your connection and try again.');
    files.set(path, body);
  };
  if (sub.endsWith('.circom')) {
    // A link to one circuit: read it and whatever it includes, nothing else.
    const has = new Set(all.map((f) => f.path));
    for (let next = [sub]; next.length;) {
      await Promise.all(next.map(read));
      next = [...new Set(next.flatMap((f) => [...strip(files.get(f)).matchAll(/include\s+"([^"]+)"/g)].map((m) => beside(f, m[1]))))].filter((f) => has.has(f) && !files.has(f));
    }
  } else await Promise.all(want.slice(0, LIMIT).map((f) => read(f.path)));
  const d = disk(files);
  return {
    files,
    disk: { ...d, all: d.list, list: (endings) => d.list(endings).filter(inPart) },
    note: !sub.endsWith('.circom') && (truncated || want.length > LIMIT) ? `This project is large, so only its first ${files.size} circuit and contract files were read.` : undefined,
    link: (f, line) => `https://github.com/${owner}/${repo}/blob/${ref}/${f}#L${line}`,
  };
}

/** The example behind "a circuit that can't move yet". */
export const TRAP = `pragma circom 2.1.6;
include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";

template SecretBalance() {
  signal input balance;
  signal input salt;
  signal output commitment;

  component bits = Num2Bits(254);
  bits.in <== balance;

  component hash = Poseidon(2);
  hash.inputs[0] <== balance;
  hash.inputs[1] <== salt;
  commitment <== hash.out;
}

component main = SecretBalance();`;
