# For agents

Run `npm install`, then `npm run demo` (seconds, no keys) and `npm test`.

To move a project off BN254 (Circom, or Noir through nbls):
1. `node bin/exit254.js check <folder> --json`. Findings: `swap` is handled by the tool, `stop` needs a human decision, `todo` is code around the circuit.
2. `node bin/exit254.js move <folder> --out <new folder>`. Never point `--out` at the original.
3. Regenerate the verifying key and test proofs, then run the project's own tests. They decide whether the move worked.

Do not work around a `stop`. Each one compiles fine and is wrong.

The linter lives in `src/lint-core.js` with no file access, because the page runs it too. Page look and rules: `DESIGN.md`.

Rebuild generated files: `node scripts/build-example.mjs`, `node scripts/contract-fixtures.mjs`, `node scripts/build-site.mjs`.
