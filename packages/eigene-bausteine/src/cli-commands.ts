/**
 * The commands of `cli.ts` (decision 0043, „Teilen in drei Stufen"): neu,
 * pruefen, vorschau, teilen — each with --hilfe. German output; exit code 0
 * ok, 1 refused (definition or check failed), 2 usage error. Reads and writes
 * only the files named on the command line; no network. Not exported from
 * the package index — the browser build never sees node:fs.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { csvToTable, excelToTable } from '@lv-studio/wandler';
import { checkDefinition, preview as vorschauLauf } from './editor.js';
import {
  type Output,
  BLOCK_FORMAT,
  blockFromObject,
  readBlock,
  type OwnBlock,
  type Input,
  ALLOWED_OUTPUTS,
  ALLOWED_INPUTS,
  LICENCES,
  type Licence,
  newTier,
  VISIBILITIES,
  type Visibility,
  tierRenamed,
} from './format.js';
import type { Run } from './interpreter.js';
import {
  publicBundle,
  tierReport,
  tierCheck,
  teamFile,
  setSharing,
} from './tiers.js';
import { type Tabelle, cellText } from './table.js';
import {
  blockFileName,
  exportBlock,
  VISIBILITY_TEXT,
  visibilitySentence,
} from './sharing.js';

export interface CliIo {
  out: (text: string) => void;
  error: (text: string) => void;
  /** Base for relative paths; default `process.cwd()`. */
  cwd?: string;
}

const PHASES = [
  'grundlagen',
  'produkte',
  'vorlagen',
  'mengen',
  'texte',
  'uebergeordnet',
  'export',
  'leselv',
  'offen',
] as const;

const CALL =
  'node --import ./packages/mcp-helper/bin/lader.mjs packages/eigene-bausteine/src/cli.ts';

export const HELP: Record<'allgemein' | 'neu' | 'pruefen' | 'vorschau' | 'teilen', string> = {
  allgemein: `lv-baustein — eigene Bausteine ohne Programmcode (lvstudio-baustein/1)

Aufruf: ${CALL} <befehl> …

  neu       legt ein gültiges Gerüst an (Spalten + Textvorlage)
  pruefen   liest eine Bausteindatei streng und nennt jede Meldung mit Ort
  vorschau  rechnet den Baustein über eine Tabelle (.xlsx/.csv) und zeigt das Ergebnis
  teilen    setzt die Stufe (privat, team, oeffentlich) und prüft dafür

Jeder Befehl hat --hilfe. Exit-Code: 0 in Ordnung, 1 abgelehnt, 2 Aufruf fehlerhaft.
`,
  neu: `neu --id <id> --name "<name>" [--phase mengen] [--ein list] [--aus positions] [--datei <pfad>]
    [--autor "<autor>"] [--beschreibung "<text>"]

Schreibt ein gültiges Gerüst nach <id>-1.0.0.lvbaustein.json (oder --datei).
  --id      Kennung mit Namensraum, klein: buero.tueren-zu-lv, gemeinschaft.bodenablaeufe
  --name    Anzeigename
  --phase   ${PHASES.join(', ')}
  --ein     Eingänge, mit Komma: ${ALLOWED_INPUTS.join(', ')} (Vorgabe list)
  --aus     Ausgänge, mit Komma: ${ALLOWED_OUTPUTS.join(', ')} (Vorgabe positions; lv geht nie)
Eine vorhandene Datei wird nicht überschrieben.
`,
  pruefen: `pruefen <baustein.lvbaustein.json>

Liest die Datei mit dem strengen Leser (unbekannte Felder werden abgelehnt) und
nennt jede Meldung der Editor-Prüfung mit ihrem Ort. Exit 1 bei einem Fehler.
`,
  vorschau: `vorschau <baustein.lvbaustein.json> <tabelle.xlsx|csv> [--zeilen 20|alle] [--json]

Rechnet den Baustein über die Tabelle (wie im Editor): Bericht je Teil, die
entstehenden Positionen / Liste / Befunde als Tabelle und jede nicht
übernommene Zeile mit Grund. --json gibt den ganzen Lauf als JSON aus.
`,
  teilen: `teilen <baustein.lvbaustein.json> --stufe privat|team|oeffentlich
    [--beispiel <tabelle.xlsx|csv>] [--lizenz ${LICENCES.join('|')}] [--ausgabe <ordner>]
    [--fiktiv] [--schlagworte a,b] [--gewerke a,b] [--kontakt "<text>"] [--produkte-bestaetigt]

Setzt „teilen“ und prüft für die Stufe:
  privat        nur für mich: prüft nur und sagt, wo der Baustein liegt (Bibliothek im Browser)
  team          für das eigene Team oder Büro: schreibt <id>-<version>.lvbaustein.json
                für den gemeinsamen Ordner <Ablage>/12_Bausteine/
  oeffentlich   für alle, über GitHub: baut <id>-<version>.lvbaustein.zip (Definition, LIESMICH.md, beispiel.*,
                datei-ids.txt) — nur wenn die Veröffentlichungsprüfung besteht
  --ausgabe     Zielordner (Vorgabe: aktueller Ordner)
  --fiktiv      bestätigt: die Beispieltabelle ist frei erfunden (Pflicht für oeffentlich)
  --produkte-bestaetigt  der Lizenzgeber bestätigt angehakte Produktspalten
LV-Studio sendet nichts: das Paket reichst du selbst ein (z. B. als Pull Request an ein
Gemeinschafts-Repository — eines gibt es noch nicht).
`,
};

/* ---------------- arguments ---------------- */

const SWITCHES = new Set(['hilfe', 'json', 'fiktiv', 'produkte-bestaetigt']);

class CallError extends Error {}

interface Arguments {
  positional: string[];
  values: Map<string, string>;
  switches: Set<string>;
}

function read(argv: readonly string[], allowed: readonly string[]): Arguments {
  const out: Arguments = { positional: [], values: new Map(), switches: new Set() };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] as string;
    if (a === '-h' || a === '--help') {
      out.switches.add('hilfe');
      continue;
    }
    if (!a.startsWith('--')) {
      out.positional.push(a);
      continue;
    }
    const same = a.indexOf('=');
    const name = same > 0 ? a.slice(2, same) : a.slice(2);
    if (name !== 'hilfe' && !allowed.includes(name)) {
      throw new CallError(`Unbekannte Option --${name}.`);
    }
    if (SWITCHES.has(name)) {
      out.switches.add(name);
      continue;
    }
    const value = same > 0 ? a.slice(same + 1) : argv[++i];
    if (value === undefined || (same < 0 && value.startsWith('--'))) {
      throw new CallError(`--${name} braucht einen Wert.`);
    }
    out.values.set(name, value);
  }
  return out;
}

const commaList = (s: string | undefined) =>
  (s ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '');

/* ---------------- helpers ---------------- */

function absolute(io: CliIo, p: string): string {
  return path.resolve(io.cwd ?? process.cwd(), p);
}

function readDefinition(io: CliIo, file: string): OwnBlock | null {
  const filePath = absolute(io, file);
  if (!fs.existsSync(filePath)) {
    io.error(`Datei nicht gefunden: ${file}`);
    return null;
  }
  const r = readBlock(fs.readFileSync(filePath, 'utf-8'));
  if (!r.ok) {
    io.out(`ABGELEHNT ${file}: ${r.error}`);
    for (const g of r.reasons) io.out(`  FEHLER  ${g}`);
    return null;
  }
  for (const h of r.hints ?? []) io.out(`Hinweis: ${h}`);
  return r.block;
}

async function readTable(io: CliIo, file: string): Promise<Tabelle | null> {
  const filePath = absolute(io, file);
  if (!fs.existsSync(filePath)) {
    io.error(`Tabelle nicht gefunden: ${file}`);
    return null;
  }
  const bytes = new Uint8Array(fs.readFileSync(filePath));
  const name = path.basename(filePath);
  const ending = name.toLowerCase().split('.').pop();
  const r =
    ending === 'xlsx'
      ? await excelToTable(bytes)
      : ending === 'csv'
        ? csvToTable(bytes, name)
        : null;
  if (!r) throw new CallError(`${name}: nur .xlsx oder .csv.`);
  if (!r.ok) {
    io.out(`Tabelle nicht lesbar: ${name}: ${r.fehler}`);
    return null;
  }
  return { ...r.ergebnis, name };
}

/** A plain text table: columns padded, long cells cut. */
function textTable(header: string[], rows: string[][]): string[] {
  const short = (s: string) => {
    const one = s.replace(/\s*\n\s*/g, ' / ');
    return one.length > 60 ? `${one.slice(0, 59)}…` : one;
  };
  const z = rows.map((r) => r.map(short));
  const width = header.map((k, i) => Math.max(k.length, ...z.map((r) => (r[i] ?? '').length)));
  const fmt = (r: string[]) =>
    r
      .map((c, i) => c.padEnd(width[i] ?? 0))
      .join(' | ')
      .trimEnd();
  return [fmt(header), width.map((b) => '-'.repeat(b)).join('-+-'), ...z.map(fmt)];
}

function numeric(n: number): string {
  return cellText(n);
}

/* ---------------- commands ---------------- */

function scaffold(argv: readonly string[], io: CliIo): number {
  const a = read(argv, ['id', 'name', 'phase', 'ein', 'aus', 'datei', 'autor', 'beschreibung']);
  if (a.switches.has('hilfe')) {
    io.out(HELP.neu);
    return 0;
  }
  if (a.positional.length > 0) throw new CallError(`Unerwartet: ${a.positional.join(' ')}`);
  const id = a.values.get('id');
  const name = a.values.get('name');
  if (!id || !name) throw new CallError('--id und --name sind nötig.');
  const phase = a.values.get('phase');
  if (phase !== undefined && !(PHASES as readonly string[]).includes(phase)) {
    throw new CallError(`--phase „${phase}“ unbekannt (${PHASES.join(', ')}).`);
  }
  const incoming = commaList(a.values.get('ein') ?? 'list') as Input[];
  const out = commaList(a.values.get('aus') ?? 'positions') as Output[];
  const checkBlock = out.includes('findings');
  const b = {
    format: BLOCK_FORMAT,
    id,
    name,
    beschreibung: a.values.get('beschreibung') ?? '',
    autor: a.values.get('autor') ?? '',
    version: '1.0.0',
    ...(phase ? { phase } : {}),
    eingaenge: incoming,
    ausgaenge: out,
    teile: [
      {
        art: 'spalten',
        felder: [{ feld: 'bezeichnung', ueberschriften: ['Bezeichnung'], pflicht: true }],
      },
      checkBlock
        ? {
            art: 'pruefen',
            pruefungen: [
              {
                name: 'Prüfung 1',
                wenn: [{ spalte: 'bezeichnung', op: 'fehlt' }],
                text: 'Zeile ohne Bezeichnung',
                hinweis: 'Bezeichnung in der Tabelle ergänzen.',
              },
            ],
          }
        : {
            art: 'vorlage',
            kurztext: '{bezeichnung}',
            langtext: '',
            menge: { art: 'anzahl' },
            einheit: 'Stk',
          },
    ],
  };
  const r = blockFromObject(b);
  if (!r.ok) {
    io.out(`ABGELEHNT: ${r.error}`);
    for (const g of r.reasons) io.out(`  FEHLER  ${g}`);
    return 1;
  }
  const target = absolute(io, a.values.get('datei') ?? blockFileName(r.block));
  if (fs.existsSync(target)) {
    io.out(`ABGELEHNT: ${target} gibt es schon — nicht überschrieben.`);
    return 1;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, exportBlock(r.block).content, 'utf-8');
  io.out(`Geschrieben: ${target}`);
  io.out(
    `Gerüst: ${r.block.teile.length} Teile (Spalten zuordnen, ${checkBlock ? 'Prüfen' : 'Textvorlage'}). Weiter: Überschriften und Vorlage anpassen, dann „pruefen“ und „vorschau“.`,
  );
  return 0;
}

function check(argv: readonly string[], io: CliIo): number {
  const a = read(argv, []);
  if (a.switches.has('hilfe')) {
    io.out(HELP.pruefen);
    return 0;
  }
  if (a.positional.length !== 1) throw new CallError('Genau eine Bausteindatei angeben.');
  const file = a.positional[0] as string;
  const b = readDefinition(io, file);
  if (!b) return 1;
  const messages = checkDefinition(b);
  io.out(`${b.name} v${b.version} (${b.id}) — Stufe: ${visibilitySentence(b)}`);
  for (const m of messages) {
    io.out(
      `  ${m.kind === 'fehler' ? 'FEHLER ' : 'Hinweis'} ${m.part ? `Teil ${m.part}: ` : 'Baustein: '}${m.text}`,
    );
  }
  const error = messages.filter((m) => m.kind === 'fehler').length;
  io.out(
    error === 0
      ? `In Ordnung: ${messages.length} Hinweis(e), kein Fehler.`
      : `${error} Fehler — so nicht verwendbar.`,
  );
  return error === 0 ? 0 : 1;
}

function printRun(run: Run, io: CliIo): void {
  io.out(run.summary);
  for (const m of run.messages) io.out(`  ${m.kind}: ${m.text}${m.row ? ` (${m.row})` : ''}`);
  io.out('');
  io.out('Bericht je Teil:');
  for (const t of run.parts) {
    io.out(
      `  ${t.number}. ${t.title} — ${t.description} [${t.rowsBefore} → ${t.rowsAfter} Zeilen]`,
    );
    for (const m of t.messages)
      io.out(`     ${m.kind}: ${m.text}${m.row ? ` (${m.row})` : ''}`);
  }
  if (run.positions) {
    io.out('');
    io.out(`Positionen (${run.positions.proposals.length}):`);
    const rows = run.positions.proposals.map((p, i) => [
      String(i + 1),
      p.titleKey,
      p.shortText,
      p.mengeFehlt ? 'fehlt' : numeric(p.quantity),
      p.unit,
      String(p.contributions.length),
    ]);
    for (const z of textTable(
      ['Nr.', 'Titel', 'Kurztext', 'Menge', 'Einheit', 'Zeilen'],
      rows,
    )) {
      io.out(`  ${z}`);
    }
    for (const w of run.positions.warnings) io.out(`  Warnung: ${w.text}`);
  }
  if (run.list) {
    io.out('');
    io.out(`Liste (${run.list.zeilen.length} Zeilen):`);
    const columnsPart = run.list.spalten;
    const rows = run.list.zeilen.map((z) => columnsPart.map((s) => cellText(z[s.key] ?? null)));
    for (const z of textTable(
      columnsPart.map((s) => s.label),
      rows,
    )) {
      io.out(`  ${z}`);
    }
  }
  if (run.findings) {
    io.out('');
    io.out(`Befunde (${run.findings.length}):`);
    const rows = run.findings.map((f) => [
      f.severity,
      f.row,
      f.text,
      f.evidence.map((b) => `${b.label}: ${b.value}`).join('; '),
    ]);
    for (const z of textTable(['Schwere', 'Zeile', 'Befund', 'Belege'], rows)) io.out(`  ${z}`);
    for (const n of run.notChecked) {
      io.out(`  nicht geprüft: ${n.check}, ${n.row} — „${n.silent}“ fehlt`);
    }
  }
  io.out('');
  io.out(`Nicht übernommen (${run.discarded.length}):`);
  for (const v of run.discarded) {
    io.out(`  ${v.row}${v.part ? ` (Teil ${v.part})` : ''}: ${v.reason}`);
  }
}

async function preview(argv: readonly string[], io: CliIo): Promise<number> {
  const a = read(argv, ['zeilen', 'json']);
  if (a.switches.has('hilfe')) {
    io.out(HELP.vorschau);
    return 0;
  }
  if (a.positional.length !== 2) throw new CallError('Bausteindatei und Tabelle angeben.');
  const raw = a.values.get('zeilen') ?? '20';
  const n = raw === 'alle' ? undefined : Number(raw);
  if (n !== undefined && (!Number.isInteger(n) || n < 1)) {
    throw new CallError(`--zeilen „${raw}“: eine ganze Zahl ab 1 oder „alle“.`);
  }
  const b = readDefinition(io, a.positional[0] as string);
  if (!b) return 1;
  const t = await readTable(io, a.positional[1] as string);
  if (!t) return 1;
  const error = checkDefinition(b, [t]).filter((m) => m.kind === 'fehler');
  if (error.length > 0) {
    io.out(`ABGELEHNT: ${error.length} Fehler in der Definition — keine Vorschau.`);
    for (const m of error) io.out(`  FEHLER  ${m.part ? `Teil ${m.part}: ` : ''}${m.text}`);
    return 1;
  }
  const run = vorschauLauf(b, [t], n ?? Number.MAX_SAFE_INTEGER);
  if (a.switches.has('json')) io.out(JSON.stringify(run, null, 2));
  else printRun(run, io);
  return 0;
}

async function sharing(argv: readonly string[], io: CliIo): Promise<number> {
  const a = read(argv, [
    'stufe',
    'beispiel',
    'lizenz',
    'ausgabe',
    'fiktiv',
    'schlagworte',
    'gewerke',
    'kontakt',
    'produkte-bestaetigt',
  ]);
  if (a.switches.has('hilfe')) {
    io.out(HELP.teilen);
    return 0;
  }
  if (a.positional.length !== 1) throw new CallError('Genau eine Bausteindatei angeben.');
  const tierRaw = a.values.get('stufe');
  const renamed = tierRaw === undefined ? undefined : newTier(tierRaw);
  const tier = renamed ?? tierRaw;
  if (renamed && tierRaw) io.out(`Hinweis: ${tierRenamed(tierRaw)}`);
  if (!tier || !(VISIBILITIES as readonly string[]).includes(tier)) {
    throw new CallError(`--stufe ${VISIBILITIES.join('|')} ist nötig.`);
  }
  const licence = a.values.get('lizenz');
  if (licence !== undefined && !(LICENCES as readonly string[]).includes(licence)) {
    throw new CallError(`--lizenz „${licence}“: ${LICENCES.join(', ')}.`);
  }
  const b0 = readDefinition(io, a.positional[0] as string);
  if (!b0) return 1;
  const examplePath = a.values.get('beispiel');
  const table = examplePath ? await readTable(io, examplePath) : undefined;
  if (table === null) return 1;
  const format = examplePath?.toLowerCase().endsWith('.xlsx') ? 'xlsx' : 'csv';
  const fictitious = a.switches.has('fiktiv') || b0.teilen?.beispiel?.fiktiv === true;
  const b = setSharing(b0, tier as Visibility, {
    ...(licence ? { lizenz: licence as Licence } : {}),
    ...(a.values.has('schlagworte') ? { schlagworte: commaList(a.values.get('schlagworte')) } : {}),
    ...(a.values.has('gewerke') ? { gewerke: commaList(a.values.get('gewerke')) } : {}),
    ...(a.values.has('kontakt') ? { kontakt: a.values.get('kontakt') } : {}),
    ...(table ? { beispiel: { datei: `beispiel.${format}`, fiktiv: fictitious } } : {}),
  });
  const options = { productNamesConfirmed: a.switches.has('produkte-bestaetigt') };
  const output = absolute(io, a.values.get('ausgabe') ?? '.');
  io.out(`${b.name} v${b.version} (${b.id}) — ${VISIBILITY_TEXT[tier as Visibility]}`);

  if (tier === 'oeffentlich') {
    if (!table) {
      const p = tierCheck(b, 'oeffentlich', undefined, options);
      for (const z of tierReport(p)) io.out(z);
      io.out('Kein Paket gebaut.');
      return 1;
    }
    const r = await publicBundle(b, table, { ...options, format });
    for (const z of tierReport(r.check)) io.out(z);
    if (!r.ok) {
      io.out('Kein Paket gebaut: erst die Fehler oben beheben.');
      return 1;
    }
    fs.mkdirSync(output, { recursive: true });
    const target = path.join(output, r.name);
    fs.writeFileSync(target, r.bytes);
    io.out(`Paket geschrieben: ${target}`);
    for (const d of r.files) io.out(`  ${d.sha256}  ${d.name}`);
    io.out('  (datei-ids.txt)');
    io.out(
      'LV-Studio sendet nichts. Einreichen per Pull Request an das öffentliche GitHub-Repository für LV-Studio-Bausteine (gibt es noch nicht); eine zweite Person prüft.',
    );
    return 0;
  }

  const p = tierCheck(b, tier as Visibility, table, options);
  for (const z of tierReport(p)) io.out(z);
  if (!p.ok) return 1;
  if (tier === 'team') {
    const d = teamFile(b);
    fs.mkdirSync(output, { recursive: true });
    const target = path.join(output, d.name);
    fs.writeFileSync(target, d.content, 'utf-8');
    io.out(`Geschrieben: ${target}`);
    io.out(`In die gemeinsame Ablage legen: <Ablage>/${d.filePath}`);
    return 0;
  }
  io.out(
    'Nichts geschrieben. Privat liegt ein Baustein in der eigenen Bibliothek im Browser: im Editor „speichern“ und „privat“ wählen, oder die Datei über „Baustein aus Datei laden …“ einlesen.',
  );
  return 0;
}

/* ---------------- main ---------------- */

const STANDARD_IO: CliIo = {
  out: (t) => process.stdout.write(`${t}\n`),
  error: (t) => process.stderr.write(`${t}\n`),
};

/** Run one command; returns the exit code (0 ok, 1 refused, 2 usage error). */
export async function main(argv: readonly string[], io: CliIo = STANDARD_IO): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case undefined:
      case '--hilfe':
      case '-h':
      case '--help':
      case 'hilfe':
        io.out(HELP.allgemein);
        return command === undefined ? 2 : 0;
      case 'neu':
        return scaffold(rest, io);
      case 'pruefen':
        return check(rest, io);
      case 'vorschau':
        return await preview(rest, io);
      case 'teilen':
        return await sharing(rest, io);
      default:
        io.error(`Unbekannter Befehl „${command}“.\n\n${HELP.allgemein}`);
        return 2;
    }
  } catch (e) {
    if (e instanceof CallError) {
      const h = HELP[command as keyof typeof HELP] ?? HELP.allgemein;
      io.error(`${e.message}\n\n${h}`);
      return 2;
    }
    throw e;
  }
}
