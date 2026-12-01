/**
 * Run the evaluation harness from Node (a manual step; CI runs the mock in
 * `eval.test.ts`).
 *
 *   node --import ./packages/mcp-helper/bin/lader.mjs packages/befehle/src/eval/run.ts --modell mock
 *   node --import ./packages/mcp-helper/bin/lader.mjs packages/befehle/src/eval/run.ts --modell ollama:llama3.2 [--url http://127.0.0.1:11434] [--denken] [--zeitlimit <s>] [--kontext <tokens>]
 *   node --import tsx packages/befehle/src/eval/run.ts --modell ollama:llama3.2      (with tsx installed)
 *
 * Node ≥ 22.18 strips the types itself; the loader only maps `./x.js` to
 * `./x.ts` (decision 0039). The Ollama address is given here explicitly —
 * nothing calls a model unless somebody asked for it.
 */
import { mockAdapter } from '../mock.js';
import type { ModelAdapter } from '../model.js';
import { ollamaAdapter } from '../ollama.js';
import { reportText, rate } from './rate.js';

function value(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const model = value('modell') ?? 'mock';
let adapter: ModelAdapter;
if (model === 'mock') {
  adapter = mockAdapter();
} else if (model.startsWith('ollama:')) {
  adapter = ollamaAdapter({
    url: value('url') ?? 'http://127.0.0.1:11434',
    modell: model.slice('ollama:'.length),
    denken: process.argv.includes('--denken'),
    kontext: value('kontext') ? Number(value('kontext')) : undefined,
    zeitlimit: value('zeitlimit') ? Number(value('zeitlimit')) * 1000 : undefined,
  });
} else {
  console.error(`Unbekanntes Modell „${model}". Erlaubt: mock, ollama:<name>.`);
  process.exit(2);
}

const r = await rate(adapter);
console.log(reportText(r));
if (process.argv.includes('--json')) console.log(JSON.stringify(r, null, 2));
