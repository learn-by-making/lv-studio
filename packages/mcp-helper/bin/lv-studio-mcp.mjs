#!/usr/bin/env node
// Start the helper without tsx: Node >= 22.18 (or 23.6+) strips TypeScript
// types natively; `lader.mjs` maps the workspace's `./x.js` imports to `./x.ts`.
// For older Node use: node --import tsx packages/mcp-helper/src/cli.ts …
import './lader.mjs';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18) || (major === 23 && minor < 6)) {
  process.stderr.write(
    `lv-studio-mcp: Node ${process.versions.node} kann TypeScript nicht selbst lesen. ` +
      'Node 22.18 oder neuer verwenden, oder: node --import tsx packages/mcp-helper/src/cli.ts …\n',
  );
  process.exit(2);
}
await import('../src/cli.ts');
