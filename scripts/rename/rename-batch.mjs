// Rename the identifiers of one package to English in ONE batch (docs/renaming.md).
//
//   node scripts/rename/rename-batch.mjs scripts/rename/maps/<package>.json [--dry]
//
// The map: package, names, members, membersIn, typeMembers, keysIn, files (see docs/renaming.md).
// `typeMembers` also names Zod schemas: the keys of a `z.object({ … })` assigned to that variable.
// Why a batch: the first tool (rename.mjs, removed) renamed one declaration at a time, which rewrote files under
// the language service; positions went stale and large packages got wrong identifiers renamed
// (getState → loadedProject, Map → input). Here every rename location is asked of the language
// service on the UNTOUCHED project first, every location is checked to still read the old name,
// and then each file is edited once, from its end to its start. Nothing can shift.
//
// Phase 1: rename locations of every mapped declaration, collected and checked, applied per file.
// Phase 2: a named re-export that kept the old name (`export { NEW as OLD }`) is renamed through,
//          on a freshly loaded project, and written as `export { NEW }`.
// Phase 3: file moves (imports follow; the `.js` ending on relative imports is kept).
//
// --dry prints what would change and writes nothing.
import fs from 'node:fs';
import { Node, Project, SyntaxKind } from 'ts-morph';

const repo = process.cwd().replaceAll('\\', '/');
const map = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const dry = process.argv.includes('--dry');
const t0 = Date.now();
const log = (s) => console.log(`${s} (${Math.round((Date.now() - t0) / 1000)} s)`);

function load() {
  const project = new Project({
    compilerOptions: { target: 99, module: 99, moduleResolution: 100, jsx: 4, strict: true, skipLibCheck: true },
    skipAddingFilesFromTsConfig: true,
  });
  for (const g of ['packages/*/src/**/*.{ts,tsx}', 'packages/wandler/drehscheibe/src/**/*.{ts,tsx}', 'modules/*/src/**/*.{ts,tsx}', 'apps/*/src/**/*.{ts,tsx}', 'apps/*/*.ts', 'packages/*/scripts/**/*.ts']) {
    project.addSourceFilesAtPaths(`${repo}/${g}`);
  }
  for (const sf of project.getSourceFiles()) if (sf.getFilePath().includes('.gen.')) project.removeSourceFile(sf);
  return project;
}

const pkgDir = `${repo}/${map.package}`;
const inPkg = (sf) => sf.getFilePath().startsWith(`${pkgDir}/`);
const DECL = new Set([
  SyntaxKind.FunctionDeclaration,
  SyntaxKind.VariableDeclaration,
  SyntaxKind.InterfaceDeclaration,
  SyntaxKind.TypeAliasDeclaration,
  SyntaxKind.ClassDeclaration,
  SyntaxKind.EnumDeclaration,
  SyntaxKind.Parameter,
  SyntaxKind.BindingElement,
]);
const MEMBER = new Set([SyntaxKind.PropertySignature, SyntaxKind.MethodSignature]);
const KEY = new Set([SyntaxKind.PropertyAssignment, SyntaxKind.ShorthandPropertyAssignment, SyntaxKind.MethodDeclaration]);
const tableIn = (field, sf) => {
  for (const [file, table] of Object.entries(map[field] ?? {})) if (sf.getFilePath() === `${pkgDir}/${file}`) return table;
  return null;
};

/** Edits per file: key "start:length" → { start, length, text, from }. */
function newEdits() {
  return new Map();
}
const problems = [];
// Only the repo's own sources are ever edited: never node_modules, never a library's types (the
// first tool wrote into zustand's and React's .d.ts files).
const editable = (fileName) =>
  fileName.startsWith(`${repo}/`) && !fileName.includes('/node_modules/') && /^(packages|modules|apps)\//.test(fileName.slice(repo.length + 1));
function addEdit(edits, project, fileName, start, length, text, from) {
  if (!editable(fileName)) return problems.push(`${fileName}: outside the repo's sources — not edited`);
  const sf = project.getSourceFile(fileName);
  if (!sf) return problems.push(`no file ${fileName}`);
  const found = sf.getFullText().slice(start, start + length);
  if (found !== from) return problems.push(`${fileName}:${start} reads "${found}", expected "${from}" — skipped`);
  const perFile = edits.get(sf.getFilePath()) ?? new Map();
  const key = `${start}:${length}`;
  const had = perFile.get(key);
  if (had && had.text !== text) {
    // A shorthand `{ spur }` whose key (a member) and value (a local) are both renamed comes back
    // twice: `track: spur` (key renamed) and `spur: track` (value renamed). Both together: `track`.
    const merged = mergeShorthand(had.text, text, from);
    if (!merged) return problems.push(`${fileName}:${start} "${from}" → "${had.text}" and "${text}" — kept the first`);
    had.text = merged;
    return;
  }
  perFile.set(key, { start, length, text, from });
  edits.set(sf.getFilePath(), perFile);
}
function mergeShorthand(a, b, from) {
  const pa = a.split(': ');
  const pb = b.split(': ');
  if (pa.length !== 2 || pb.length !== 2) return null;
  const keyNew = pa[0] !== from ? pa[0] : pb[0];
  const valueNew = pa[1] !== from ? pa[1] : pb[1];
  if (keyNew === from || valueNew === from) {
    // One of the two already carries both names (an earlier merge): keep the one that changed both.
    if (pa[0] !== from && pa[1] !== from) return a;
    if (pb[0] !== from && pb[1] !== from) return b;
    return null;
  }
  return keyNew === valueNew ? keyNew : `${keyNew}: ${valueNew}`;
}
function apply(edits, project) {
  let n = 0;
  for (const [file, perFile] of edits) {
    const sf = project.getSourceFile(file);
    let text = sf.getFullText();
    const list = [...perFile.values()].sort((a, b) => b.start - a.start);
    let floor = Number.POSITIVE_INFINITY;
    for (const e of list) {
      if (e.start + e.length > floor) {
        problems.push(`${file}:${e.start} overlaps another edit — skipped`);
        continue;
      }
      text = text.slice(0, e.start) + e.text + text.slice(e.start + e.length);
      floor = e.start;
      n++;
    }
    if (!dry) fs.writeFileSync(file, text);
  }
  return n;
}

// ---------- phase 1 ----------
let project = load();
log(`loaded ${project.getSourceFiles().length} files`);
const ls = project.getLanguageService().compilerObject;
const edits = newEdits();
let declarations = 0;
for (const sf of project.getSourceFiles().filter(inPkg)) {
  const keys = tableIn('keysIn', sf);
  const members = tableIn('membersIn', sf);
  sf.forEachDescendant((n) => {
    const k = n.getKind();
    let table = DECL.has(k) ? map.names : MEMBER.has(k) ? (members ?? map.members) : KEY.has(k) ? keys : null;
    if (MEMBER.has(k) && map.typeMembers) {
      const owner = n.getFirstAncestor((a) => Node.isInterfaceDeclaration(a) || Node.isTypeAliasDeclaration(a));
      const own = owner && map.typeMembers[owner.getName()];
      if (own) table = own;
      else if (!members && !map.members) table = null;
    }
    // A Zod schema has no members, only the keys of `z.object({ … })`: `typeMembers` keyed by the
    // schema's variable name renames them (format step: the `.gbn` schemas in packages/lv-model).
    if (k === SyntaxKind.PropertyAssignment && map.typeMembers) {
      const literal = n.getParent();
      const call = literal?.getParent();
      if (Node.isCallExpression(call) && /(^|\.)object$/.test(call.getExpression().getText())) {
        const owner = n.getFirstAncestorByKind(SyntaxKind.VariableDeclaration);
        const own = owner && map.typeMembers[owner.getName()];
        if (own) table = own;
      }
    }
    if (!table) return;
    const nameNode = n.getNameNode?.();
    if (!nameNode || !Node.isIdentifier(nameNode)) return;
    // A destructured name that only renames a property (`{ a: b }`) is renamed through `b`.
    if (k === SyntaxKind.BindingElement && n.getPropertyNameNode()) return;
    const from = nameNode.getText();
    const to = Object.hasOwn(table, from) ? table[from] : undefined;
    if (!to || to === from) return;
    const locations = ls.findRenameLocations(sf.getFilePath(), nameNode.getStart(), false, false, {
      providePrefixAndSuffixTextForRename: true,
    });
    if (!locations) return problems.push(`${sf.getFilePath()}: "${from}" cannot be renamed`);
    declarations++;
    for (const l of locations) {
      addEdit(edits, project, l.fileName, l.textSpan.start, l.textSpan.length, `${l.prefixText ?? ''}${to}${l.suffixText ?? ''}`, from);
    }
  });
}
log(`phase 1: ${declarations} declarations, ${apply(edits, project)} edits in ${edits.size} files`);

// ---------- phase 2: re-export aliases ----------
if (!dry) {
  project = load();
  const ls2 = project.getLanguageService().compilerObject;
  const aliasEdits = newEdits();
  let aliases = 0;
  for (const sf of project.getSourceFiles().filter(inPkg)) {
    for (const spec of sf.getDescendantsOfKind(SyntaxKind.ExportSpecifier)) {
      const alias = spec.getAliasNode();
      if (!alias || !Node.isIdentifier(alias)) continue;
      const from = alias.getText();
      const to = Object.hasOwn(map.names, from) ? map.names[from] : undefined;
      if (!to || spec.getNameNode().getText() !== to) continue;
      aliases++;
      for (const l of ls2.findRenameLocations(sf.getFilePath(), alias.getStart(), false, false, {}) ?? []) {
        const inSpec = l.fileName === sf.getFilePath() && l.textSpan.start === alias.getStart();
        if (inSpec) {
          // `NEW as OLD` becomes `NEW`: replace from the end of the name to the end of the alias.
          const start = spec.getNameNode().getEnd();
          addEdit(aliasEdits, project, l.fileName, start, alias.getEnd() - start, '', sf.getFullText().slice(start, alias.getEnd()));
        } else {
          addEdit(aliasEdits, project, l.fileName, l.textSpan.start, l.textSpan.length, to, from);
        }
      }
    }
  }
  if (aliases) log(`phase 2: ${aliases} re-export aliases, ${apply(aliasEdits, project)} edits`);
}

// ---------- phase 3: file moves ----------
if (!dry && map.files && Object.keys(map.files).length) {
  project = load();
  const moved = new Set();
  for (const [from, to] of Object.entries(map.files)) {
    const sf = project.getSourceFile(`${pkgDir}/src/${from}`);
    if (!sf) {
      problems.push(`no file ${from}`);
      continue;
    }
    sf.move(`${pkgDir}/src/${to}`);
    moved.add(sf);
  }
  for (const sf of project.getSourceFiles()) {
    for (const decl of [...sf.getImportDeclarations(), ...sf.getExportDeclarations()]) {
      const target = decl.getModuleSpecifierSourceFile();
      const spec = decl.getModuleSpecifierValue();
      if (target && moved.has(target) && spec?.startsWith('.') && !/\.(js|json)$/.test(spec)) decl.setModuleSpecifier(`${spec}.js`);
    }
  }
  await project.save();
  log(`phase 3: ${moved.size} files moved`);
}

for (const p of problems) console.log(`  ! ${p}`);
log(dry ? 'dry run, nothing written' : 'saved');
