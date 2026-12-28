import fs from 'node:fs';
import path from 'node:path';

/** Folder of an installed package, wherever npm put it. */
export function PKG(name) {
  for (let d = import.meta.dirname; ; d = path.dirname(d)) {
    const p = path.join(d, 'node_modules', name);
    if (fs.existsSync(p)) return p;
    if (d === path.dirname(d)) throw new Error(`${name} is not installed. Run: npm install`);
  }
}
