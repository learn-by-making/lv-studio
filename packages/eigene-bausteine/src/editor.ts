/**
 * The editor model: pure functions the layouts call to build a block —
 * from scratch or from a dropped sample table — add, move and remove parts,
 * see a live preview over the first rows, and „Baustein testen".
 *
 * Every function returns a new definition; none touches storage. The
 * validation messages are German and say what to do.
 */
import { looksLikeProduct } from '@lv-studio/lv-model';
import { columnKey } from '@lv-studio/wandler';
import type { BlockPhase } from '@lv-studio/workflow';
import {
  BLOCK_FORMAT,
  type BlockPart,
  type Condition,
  type OwnBlock,
  contentError,
  structureError,
  type PartKind,
  versionParts,
} from './format.js';
import { execute, type Run, type RunOptions, placeholderOf } from './interpreter.js';
import { findColumn, type Tabelle } from './table.js';

export interface NewDetails {
  id: string;
  name: string;
  autor: string;
  buero?: string;
  beschreibung?: string;
  phase?: BlockPhase;
}

/** An empty block: reads a list, produces positions, no parts yet. */
export function newBlock(a: NewDetails): OwnBlock {
  return {
    format: BLOCK_FORMAT,
    id: a.id,
    name: a.name,
    beschreibung: a.beschreibung ?? '',
    autor: a.autor,
    ...(a.buero ? { buero: a.buero } : {}),
    version: '1.0.0',
    ...(a.phase ? { phase: a.phase } : {}),
    eingaenge: ['list'],
    ausgaenge: ['positions'],
    teile: [],
  };
}

/**
 * A block started from a dropped table: every heading becomes a field (its
 * own words as the synonym), and a text template names the first text
 * column. No quantity column is guessed — a column of numbers says nothing
 * about what it counts; the planner picks it. Product columns are mapped but
 * never ticked.
 */
export function fromExampleTable(table: Tabelle, a: NewDetails): OwnBlock {
  const b = newBlock(a);
  const fields = table.spalten.map((s) => ({
    feld: columnKey(s.label, s.key),
    ueberschriften: [s.label],
    ...(s.einheit ? { einheit: s.einheit } : {}),
  }));
  const textColumn = table.spalten.find(
    (s) => !looksLikeProduct(s.label) && table.zeilen.some((z) => typeof z[s.key] === 'string'),
  );
  return {
    ...b,
    teile: [
      { art: 'spalten', felder: fields },
      {
        art: 'vorlage',
        kurztext: textColumn ? `{${columnKey(textColumn.label, textColumn.key)}}` : '',
        langtext: '',
      },
    ],
  };
}

/** A new part of a kind with sensible empty settings (nothing invented, nothing ticked). */
export function newPart(kind: PartKind): BlockPart {
  switch (kind) {
    case 'spalten':
      return { art: kind, felder: [{ feld: 'bezeichnung', ueberschriften: ['Bezeichnung'] }] };
    case 'filter':
      return { art: kind, bedingungen: [], verknuepfung: 'und', unklarMitnehmen: false };
    case 'regeln':
      return { art: kind, regeln: [{ name: 'Regel 1', wenn: [], dann: {} }] };
    case 'vorlage':
      return { art: kind, kurztext: '', langtext: '' };
    case 'gruppieren':
      return { art: kind, spalten: [], menge: 'summe' };
    case 'faktor':
      return {
        art: kind,
        spalte: '',
        ziel: 'menge',
        einheit: '',
        faktor: { label: 'Faktor', value: null, unit: '', source: 'planer', confirmed: false },
      };
    case 'pruefen':
      return { art: kind, pruefungen: [{ name: 'Prüfung 1', wenn: [], text: '', hinweis: '' }] };
  }
}

export function addPart(b: OwnBlock, kind: PartKind, an?: number): OwnBlock {
  const parts = [...b.teile];
  // „Spalten zuordnen" always goes first.
  const target = kind === 'spalten' ? 0 : Math.min(Math.max(an ?? parts.length, 0), parts.length);
  parts.splice(target, 0, newPart(kind));
  return { ...b, teile: parts };
}

export function changePart(
  b: OwnBlock,
  index: number,
  part: BlockPart,
): OwnBlock {
  if (index < 0 || index >= b.teile.length) return b;
  return { ...b, teile: b.teile.map((t, i) => (i === index ? part : t)) };
}

export function movePart(b: OwnBlock, from: number, to: number): OwnBlock {
  if (from < 0 || from >= b.teile.length) return b;
  const parts = [...b.teile];
  const [t] = parts.splice(from, 1);
  parts.splice(Math.min(Math.max(to, 0), parts.length), 0, t as BlockPart);
  return { ...b, teile: parts };
}

export function removePart(b: OwnBlock, index: number): OwnBlock {
  return { ...b, teile: b.teile.filter((_, i) => i !== index) };
}

export function increaseVersion(
  b: OwnBlock,
  tier: 'patch' | 'minor' | 'major' = 'patch',
): OwnBlock {
  const [x, y, z] = versionParts(b.version);
  const v =
    tier === 'major'
      ? `${x + 1}.0.0`
      : tier === 'minor'
        ? `${x}.${y + 1}.0`
        : `${x}.${y}.${z + 1}`;
  return { ...b, version: v };
}

export interface EditorMessage {
  kind: 'fehler' | 'hinweis';
  text: string;
  /** 1-based part, where the message is about one part. */
  part?: number;
}

/**
 * Validation for the editor: the reader's reasons as `fehler`, plus — with a
 * sample table — placeholders and columns the table does not have.
 */
export function checkDefinition(
  b: OwnBlock,
  example?: readonly Tabelle[],
): EditorMessage[] {
  const out: EditorMessage[] = [];
  for (const g of [...structureError(b), ...contentError(b)]) {
    const m = /^Teil (\d+)/.exec(g);
    out.push({ kind: 'fehler', text: g, ...(m ? { part: Number(m[1]) } : {}) });
  }
  if (b.teile.length === 0) out.push({ kind: 'hinweis', text: 'Noch keine Bausteinteile.' });
  b.teile.forEach((t, i) => {
    if (t.art === 'vorlage' && t.kurztext.trim() === '') {
      out.push({
        kind: 'hinweis',
        part: i + 1,
        text: 'Kurztext ist leer — die Positionen hätten keinen Kurztext.',
      });
    }
    if (t.art === 'filter' && t.bedingungen.length === 0) {
      out.push({ kind: 'hinweis', part: i + 1, text: 'Filter ohne Bedingung behält alle Zeilen.' });
    }
    if (t.art === 'faktor' && t.faktor.value === null) {
      out.push({
        kind: 'hinweis',
        part: i + 1,
        text: `Faktor „${t.faktor.label}“ ist leer: ohne Wert keine Menge.`,
      });
    }
  });
  if (example && example.length > 0) {
    const columns = columnsByParts(b, example);
    b.teile.forEach((t, i) => {
      const texts =
        t.art === 'vorlage'
          ? [t.kurztext, t.langtext]
          : t.art === 'regeln'
            ? t.regeln.flatMap((r) => [r.dann.kurztext ?? '', r.dann.langtext ?? ''])
            : t.art === 'pruefen'
              ? t.pruefungen.map((p) => p.text)
              : [];
      for (const p of new Set(texts.flatMap(placeholderOf))) {
        if (!findColumn(columns, p)) {
          out.push({
            kind: 'fehler',
            part: i + 1,
            text: `Platzhalter {${p}}: keine solche Spalte.`,
          });
        }
      }
    });
  }
  return out;
}

/** The columns a block's later parts see, over sample tables. */
function columnsByParts(b: OwnBlock, example: readonly Tabelle[]) {
  const columnsPart = b.teile.find((t) => t.art === 'spalten');
  const base = columnsPart
    ? columnsPart.felder.map((f) => ({ key: f.feld, label: f.feld }))
    : example.flatMap((t) => t.spalten);
  const other = columnsPart?.andereBehalten ? example.flatMap((t) => t.spalten) : [];
  const factors = b.teile.flatMap((t) =>
    t.art === 'faktor' ? [{ key: t.ziel, label: t.ziel }] : [],
  );
  return [...base, ...other, ...factors];
}

/** Live preview over the first `n` rows (default 20), with the full report. */
export function preview(
  b: OwnBlock,
  tables: readonly Tabelle[],
  n = 20,
  options: Omit<RunOptions, 'nurErsteZeilen'> = {},
): Run {
  return execute(b, tables, { ...options, onlyFirstRows: n });
}

/** „Baustein testen": every row, the run report — the same interpreter the runner uses. */
export function test(
  b: OwnBlock,
  tables: readonly Tabelle[],
  options: Omit<RunOptions, 'nurErsteZeilen'> = {},
): { run: Run; messages: EditorMessage[] } {
  const messages = checkDefinition(b, tables);
  return { run: execute(b, tables, options), messages };
}

/**
 * The column names a later part may name (for the editor's dropdowns): the
 * fields of „Spalten zuordnen", then every column a factor derives — in
 * definition order. Without „Spalten zuordnen" there is nothing to offer;
 * the form then takes free text.
 */
export function availableColumns(b: OwnBlock): string[] {
  const out: string[] = [];
  for (const t of b.teile) {
    if (t.art === 'spalten') for (const f of t.felder) if (f.feld.trim()) out.push(f.feld);
    if (t.art === 'faktor' && t.ziel.trim()) out.push(t.ziel);
  }
  return [...new Set(out)];
}

/**
 * A condition with another comparison: keeps the column, and the value where
 * the new comparison takes one of the same kind; nothing is invented (a
 * „zwischen" starts with both bounds empty, which the reader reports).
 */
export function switchCondition(b: Condition, op: Condition['op']): Condition {
  const old = 'wert' in b ? b.wert : '';
  switch (op) {
    case 'gleich':
    case 'ungleich':
      return { spalte: b.spalte, op, wert: old };
    case 'enthaelt':
    case 'enthaeltNicht':
      return { spalte: b.spalte, op, wert: String(old) };
    case 'zwischen':
      return b.op === 'zwischen'
        ? b
        : { spalte: b.spalte, op, von: typeof old === 'number' ? old : null, bis: null };
    default:
      return { spalte: b.spalte, op };
  }
}
