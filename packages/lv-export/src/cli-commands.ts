/**
 * The command of `cli.ts`. German output; exit code 0 ok, 1 refused (file unreadable, price
 * files contradict the rules), 2 usage error. Reads and writes only the files named on the
 * command line; no network. Not exported from the package index — the browser build never sees
 * node:fs.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readAvaFile } from '@lv-studio/rueckimport';
import type { PriceFile } from './contract.js';
import { LV_JSON_SCHEMA } from './format.js';
import { lvJson, readSource } from './lv-json.js';

export interface CliIo {
  aus: (text: string) => void;
  fehler: (text: string) => void;
  /** Base for relative paths; default `process.cwd()`. */
  cwd?: string;
}

const USAGE = 'node --import ./packages/mcp-helper/bin/lader.mjs packages/lv-export/src/cli.ts';

export const HELP = `lv-export — das LV eines Projekts als lvstudio-lv/1 (JSON) für externe Werkzeuge

Aufruf: ${USAGE} <projekt.lvstudio|projekt.lvprojekt|projekt.gbn> [Optionen]

  -o, --ausgabe <datei>   schreibt dorthin (sonst auf die Standardausgabe)
  --x86 <datei>           Auftrag (X86) — Auftragspreis je OZ; mehrfach möglich (je Los)
  --x84 <datei>           Angebot (X84) — ersatzweise, wo die X86 nichts hat; mehrfach möglich
  --wahl <dateiname>      welches X84 gilt, wenn mehrere angegeben sind (Pflicht dann)
  --bieter <name>         Name des Bieters, wird beim Preis vermerkt
  --schema                gibt das JSON-Schema von lvstudio-lv/1 aus
  --hilfe                 diese Hilfe

Fehlende Werte bleiben null. Kostengruppen nur, wo der Planer sie gesetzt hat.
Exit-Code: 0 in Ordnung, 1 abgelehnt, 2 Aufruf fehlerhaft.
`;

interface Invocation {
  projekt?: string;
  ausgabe?: string;
  x86: string[];
  x84: string[];
  wahl?: string;
  bieter?: string;
  schema: boolean;
  hilfe: boolean;
}

function reading(args: readonly string[]): Invocation | string {
  const a: Invocation = { x86: [], x84: [], schema: false, hilfe: false };
  for (let i = 0; i < args.length; i += 1) {
    const x = args[i] as string;
    const value = (): string | null => {
      const v = args[i + 1];
      if (v === undefined || v.startsWith('--')) return null;
      i += 1;
      return v;
    };
    if (x === '--hilfe' || x === '-h' || x === '--help') a.hilfe = true;
    else if (x === '--schema') a.schema = true;
    else if (
      x === '-o' ||
      x === '--ausgabe' ||
      x === '--x86' ||
      x === '--x84' ||
      x === '--wahl' ||
      x === '--bieter'
    ) {
      const v = value();
      if (v === null) return `${x} braucht einen Wert.`;
      if (x === '--x86') a.x86.push(v);
      else if (x === '--x84') a.x84.push(v);
      else if (x === '--wahl') a.wahl = v;
      else if (x === '--bieter') a.bieter = v;
      else a.ausgabe = v;
    } else if (x.startsWith('-')) return `Unbekannte Option ${x}.`;
    else if (a.projekt === undefined) a.projekt = x;
    else return `Mehr als eine Projektdatei: ${a.projekt}, ${x}.`;
  }
  return a;
}

export async function main(args: readonly string[], io?: CliIo): Promise<number> {
  const from = io?.aus ?? ((t: string) => process.stdout.write(t));
  const error = io?.fehler ?? ((t: string) => process.stderr.write(t));
  const cwd = io?.cwd ?? process.cwd();
  const a = reading(args);
  if (typeof a === 'string') {
    error(`${a}\n\n${HELP}`);
    return 2;
  }
  if (a.hilfe) {
    from(HELP);
    return 0;
  }
  if (a.schema) {
    from(`${JSON.stringify(LV_JSON_SCHEMA, null, 2)}\n`);
    return 0;
  }
  if (!a.projekt) {
    error(`Keine Projektdatei angegeben.\n\n${HELP}`);
    return 2;
  }
  const filePath = (p: string) => path.resolve(cwd, p);
  const textOf = (p: string): string | null => {
    try {
      return fs.readFileSync(filePath(p), 'utf8');
    } catch (e) {
      error(`${p} lässt sich nicht lesen: ${e instanceof Error ? e.message : String(e)}\n`);
      return null;
    }
  };

  const projectText = textOf(a.projekt);
  if (projectText === null) return 1;
  const q = readSource(projectText, path.basename(a.projekt));
  if (!q.ok) {
    error(`${q.grund}\n`);
    return 1;
  }

  const priceFile = (p: string): PriceFile | null => {
    const t = textOf(p);
    if (t === null) return null;
    const r = readAvaFile(t, path.basename(p));
    if (!r.ok) {
      error(`${p}: ${r.fehler}\n`);
      return null;
    }
    return { datei: r.datei, ...(a.bieter ? { bieter: a.bieter } : {}) };
  };
  const x86: PriceFile[] = [];
  const x84: PriceFile[] = [];
  for (const p of a.x86) {
    const d = priceFile(p);
    if (!d) return 1;
    x86.push(d);
  }
  for (const p of a.x84) {
    const d = priceFile(p);
    if (!d) return 1;
    x84.push(d);
  }

  const r = lvJson(q.quelle, {
    auftrag: { x86, x84, ...(a.wahl ? { gewaehlt: path.basename(a.wahl) } : {}) },
  });
  if (!r.ok) {
    error(`${r.grund}\n`);
    return 1;
  }
  const json = `${JSON.stringify(r.lv, null, 2)}\n`;
  if (a.ausgabe) {
    fs.writeFileSync(filePath(a.ausgabe), json, 'utf8');
    const n = r.lv.lvs.reduce((s, lv) => s + lv.positionen.length, 0);
    from(`${a.ausgabe}: ${r.lv.lvs.length} LV, ${n} Positionen.\n`);
    for (const h of [
      ...r.lv.hinweise,
      ...r.lv.lvs.flatMap((lv) => lv.hinweise.map((x) => `${lv.name}: ${x}`)),
    ])
      from(`Hinweis: ${h}\n`);
  } else {
    from(json);
  }
  return 0;
}
