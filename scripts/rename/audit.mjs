// Audit a renaming commit: every identifier that changed must be an old -> new pair of that
// package's map. Anything else is a wrong target, a stale-offset hit or a lib global (Map, Partial,
// Uint8Array ...) that a rename hit by mistake. Hand fixes also show up; read them, they are few.
//
//   node scripts/rename/audit.mjs <commit> <map.json> [<map.json> ...]
//   node scripts/rename/audit.mjs --staged <map.json> ...      (the index, before committing)
//
// How: the diff of the commit (-U0, renames followed), the removed and added lines of a hunk are
// paired, split into tokens, and every token that differs at the same position is counted as a pair.
// Lines whose token counts differ (a hand edit) are not compared.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const [target, ...maps] = process.argv.slice(2);
if (!target || maps.length === 0) {
  console.error('usage: node scripts/rename/audit.mjs <commit|--staged> <map.json> ...');
  process.exit(2);
}
const allowed = new Set();
const add = (o, n) => allowed.add(`${o}>${n}`);
for (const f of maps) {
  const m = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const [o, n] of Object.entries(m.names ?? {})) add(o, n);
  for (const [o, n] of Object.entries(m.members ?? {})) add(o, n);
  for (const t of Object.values(m.membersIn ?? {})) for (const [o, n] of Object.entries(t)) add(o, n);
  for (const t of Object.values(m.typeMembers ?? {})) for (const [o, n] of Object.entries(t)) add(o, n);
  for (const t of Object.values(m.keysIn ?? {})) for (const [o, n] of Object.entries(t)) add(o, n);
}
const range = target === '--staged' ? ['--cached'] : [`${target}^`, target];
const diff = execFileSync('git', ['diff', ...range, '-U0', '-M30%', '--', 'packages', 'modules', 'apps'], { maxBuffer: 1 << 30 }).toString('utf8');
const tok = (s) => s.match(/[A-Za-z_$][\w$]*|[^\sA-Za-z_$]/g) ?? [];
const pairs = new Map();
let file = '';
const flush = (minus, plus) => {
  if (minus.length !== plus.length) return;
  for (let i = 0; i < minus.length; i++) {
    const a = tok(minus[i]);
    const b = tok(plus[i]);
    if (a.length !== b.length) continue;
    for (let j = 0; j < a.length; j++) {
      if (a[j] === b[j] || allowed.has(`${a[j]}>${b[j]}`)) continue;
      const k = `${a[j]}>${b[j]}`;
      const e = pairs.get(k) ?? { n: 0, files: new Set() };
      e.n++;
      e.files.add(file);
      pairs.set(k, e);
    }
  }
};
let minus = [];
let plus = [];
for (const line of diff.split('\n')) {
  if (line.startsWith('+++ ')) file = line.slice(6);
  if (line.startsWith('-') && !line.startsWith('---')) {
    if (plus.length) { flush(minus, plus); minus = []; plus = []; }
    minus.push(line.slice(1));
  } else if (line.startsWith('+') && !line.startsWith('+++')) plus.push(line.slice(1));
  else { flush(minus, plus); minus = []; plus = []; }
}
flush(minus, plus);
const rows = [...pairs].sort((x, y) => y[1].n - x[1].n);
if (rows.length === 0) console.log('ok: every changed identifier is a pair of the map');
for (const [k, e] of rows) console.log(`${k}  x${e.n}  ${[...e.files].slice(0, 2).join(', ')}`);
