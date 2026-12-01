// List every name declared in one package, grouped the way `rename-batch.mjs` takes them, as a
// starting point for its map (docs/renaming.md).
//
//   node scripts/rename/list-names.mjs packages/stapel
//
// `names`: top-level declarations, parameters, locals · `members`: interface and type-literal
// members · `keys`: object-literal keys (rename only in text-key files, never data keys) ·
// `files`: file names under src/.
import path from 'node:path';
import { Node, Project, SyntaxKind } from 'ts-morph';

const pkg = process.argv[2];
const project = new Project({ skipAddingFilesFromTsConfig: true });
project.addSourceFilesAtPaths(`${process.cwd().replaceAll('\\', '/')}/${pkg}/src/**/*.{ts,tsx}`);
const out = { names: new Set(), members: new Set(), keys: new Set(), files: new Set() };
const DECL = [
  SyntaxKind.FunctionDeclaration,
  SyntaxKind.VariableDeclaration,
  SyntaxKind.InterfaceDeclaration,
  SyntaxKind.TypeAliasDeclaration,
  SyntaxKind.ClassDeclaration,
  SyntaxKind.EnumDeclaration,
  SyntaxKind.Parameter,
  SyntaxKind.BindingElement,
];
for (const sf of project.getSourceFiles()) {
  if (sf.getFilePath().includes('.gen.')) continue;
  out.files.add(path.relative(`${pkg}/src`, sf.getFilePath()).replaceAll('\\', '/') || path.basename(sf.getFilePath()));
  sf.forEachDescendant((n) => {
    const nameNode = n.getNameNode?.();
    if (!nameNode || !Node.isIdentifier(nameNode)) return;
    const k = n.getKind();
    if (DECL.includes(k)) out.names.add(nameNode.getText());
    else if (k === SyntaxKind.PropertySignature || k === SyntaxKind.MethodSignature) out.members.add(nameNode.getText());
    else if (k === SyntaxKind.PropertyAssignment || k === SyntaxKind.MethodDeclaration) out.keys.add(nameNode.getText());
  });
}
const sorted = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v].sort()]));
console.log(JSON.stringify(sorted, null, 1));
