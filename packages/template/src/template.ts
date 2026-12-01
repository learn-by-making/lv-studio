import type { ColumnMapping } from '@lv-studio/lv-model';
import type { FieldRequirement } from '@lv-studio/module-api';

/**
 * Takeoff templates.
 *
 * The idea in one line: **the app knows what has to be measured, so it should
 * say so before anyone measures.** The field requirements come from the
 * module's own definitions (see `requirements.ts` in `modules/flaechen`);
 * this turns them into something a human or another tool can work with.
 *
 * The mirror image of a mapping profile: a profile interprets what arrives, a
 * template shapes what gets produced. And the second is cheaper — a template
 * that was used needs no column detection at all on the way back.
 */

export const TEMPLATE_VERSION = 'gbn-vorlage/1' as const;

/**
 * The marker line that makes a filled-in template recognisable. Same family as the
 * other `# lv-studio-Vorlage <format>/<n>` markers (wandler, lv-export, terminplan); the
 * format id `gbn-vorlage/1` is what tells a takeoff template apart from them.
 */
export const TEMPLATE_MARKER = '# lv-studio-Vorlage';

/**
 * The marker written before LV-Studio was renamed (`# growbyneed-Vorlage · gbn-vorlage/1 · …`).
 * Never written any more; still read, because filled-in templates come back weeks later.
 */
export const LEGACY_TEMPLATE_MARKER = '# growbyneed-Vorlage';

export interface TemplateMeta {
  version: typeof TEMPLATE_VERSION;
  /** Which module the template serves, e.g. `flaechen`. */
  module: string;
  /** Human title, e.g. "Flächengewerke — Putz, Fliesen". */
  title: string;
  /** Project this was generated for, if any. */
  project?: string;
  createdAt: string;
  /**
   * Fingerprint of the rule values in force.
   *
   * A list measured against one set of deduction rules and fed into another
   * would be quietly wrong, so the template carries where it came from.
   */
  ruleStamp: string;
  /** False while any rule value is still unconfirmed. */
  rulesConfirmed: boolean;
}

export interface TakeoffTemplate {
  meta: TemplateMeta;
  fields: FieldRequirement[];
  /**
   * The positions this template makes possible, with the unit each is billed
   * in — a list measured by area does not fit a position settled by volume.
   */
  positions: {
    key: string;
    label: string;
    title: string;
    unit: string;
    /** The planner's word for the measure, e.g. „Fläche" or „pauschal". */
    measure: string;
  }[];
  rules: {
    key: string;
    /** Which trade the value belongs to — two trades can share a label. */
    trade: string;
    label: string;
    value: string;
    unit: string;
    confirmed: boolean;
  }[];
  /** Accepted spellings per field, where the generator matches on exact words. */
  vocabulary: { field: string; label: string; values: string[] }[];
}

const SEPARATOR = ';';

function cell(value: string): string {
  return /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function row(values: readonly string[]): string {
  return values.map(cell).join(SEPARATOR);
}

/**
 * The header line a filled-in template carries.
 *
 * It sits above the column header on purpose: the importer already looks past
 * a title block to find the real header row, so a self-describing line costs
 * nothing and buys a round trip without guessing.
 */
export function markerLine(meta: TemplateMeta): string {
  return [
    `${TEMPLATE_MARKER} ${meta.version}`,
    meta.module,
    `Regelstand ${meta.ruleStamp}`,
    meta.rulesConfirmed ? 'Regeln bestätigt' : 'Regeln UNBESTÄTIGT',
    meta.createdAt.slice(0, 10),
    meta.project ?? '',
  ]
    .filter((part) => part !== '')
    .join(' · ');
}

/**
 * The table to fill in: marker, a blank line, the column header, and two
 * example rows that show the expected notation rather than describing it.
 */
export function templateCsv(template: TakeoffTemplate): string {
  const header = template.fields.map((field) =>
    field.unit ? `${field.label} [${field.unit}]` : field.label,
  );

  const example = template.fields.map((field) => field.example ?? '');
  const second = template.fields.map((field) =>
    field.field === 'number'
      ? '1.03'
      : field.field === 'name'
        ? 'Besprechung'
        : (field.example ?? ''),
  );

  const lines = [
    row([markerLine(template.meta)]),
    row(['# Zeilen mit # werden beim Einlesen übersprungen. Beispielzeilen bitte ersetzen.']),
    '',
    row(header),
    row(example),
    row(second),
  ];
  // BOM so a German Excel opens it as UTF-8 without being asked.
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** The same thing as a sheet to read, print, and take to the site. */
export function templateInstructions(template: TakeoffTemplate): string {
  const { meta } = template;
  const lines: string[] = [
    `# Aufmaß-Anleitung — ${meta.title}`,
    '',
    `Erzeugt am ${meta.createdAt.slice(0, 10)}${meta.project ? ` für ${meta.project}` : ''} · ${meta.version}`,
    '',
    '## Was gemessen wird',
    '',
    'Je Raum eine Zeile mit diesen Angaben:',
    '',
    '| Spalte | Einheit | Wofür | Beispiel |',
    '|---|---|---|---|',
  ];

  for (const field of template.fields) {
    lines.push(
      `| **${field.label}** | ${field.unit ?? '—'} | ${field.usedBy.join(', ')} | \`${field.example ?? ''}\` |`,
    );
  }

  const notes = template.fields.filter((field) => field.note);
  if (notes.length > 0) {
    lines.push('', '### Hinweise', '');
    for (const field of notes) lines.push(`- **${field.label}:** ${field.note}`);
  }

  if (template.vocabulary.length > 0) {
    lines.push(
      '',
      '## Schreibweise der Beläge',
      '',
      'Nur diese Wörter erkennt die Auswertung — je Bauteil die hier genannten.',
      'Ein anderes Wort erzeugt für dieses Bauteil **keine** Position, und zwar',
      'ohne Fehlermeldung. Lieber hier abgleichen als hinterher suchen.',
      '',
    );
    for (const entry of template.vocabulary) {
      lines.push(`- **${entry.label}:** ${entry.values.join(' · ')}`);
    }
  }

  lines.push(
    '',
    '## Daraus entstehen',
    '',
    'Mit der Abrechnungseinheit, in der sie abgerechnet werden. Die Einheit ist',
    'die Rechenvorschrift: nach Fläche gemessen passt nicht zu einer Position,',
    'die pauschal oder nach Volumen abgerechnet wird.',
    '',
    '| Titel | Position | Abrechnung | Einheit |',
    '|---|---|---|---|',
  );
  for (const position of template.positions) {
    lines.push(
      `| ${position.title} | ${position.label} | ${position.measure} | ${position.unit} |`,
    );
  }

  if (template.rules.length > 0) {
    lines.push('', '## Angewandte Regeln', '');
    for (const rule of template.rules) {
      const mark = rule.confirmed ? '' : ' — **vom Planer zu bestätigen**';
      lines.push(`- **${rule.trade}** · ${rule.label}: ${rule.value} ${rule.unit}${mark}`);
    }
  }

  lines.push(
    '',
    '---',
    '',
    'Diese Vorlage sagt, was **diese** Gewerke brauchen. Ob das Projekt weitere',
    'hat, sagt sie nicht. Die Regelwerte sind Platzhalter, bis ein Planer sie',
    'bestätigt.',
    '',
  );

  return lines.join('\n');
}

/** The machine-readable form, for a round trip that needs no detection. */
export function templateJson(template: TakeoffTemplate): string {
  return `${JSON.stringify(template, null, 2)}\n`;
}

/**
 * A column convention to hand to a measuring tool.
 *
 * Bluebeam tool sets and QGIS layer definitions are proprietary or awkward to
 * write from here; the convention is the part that always works, and it is the
 * part that actually prevents the mismatch.
 */
export function templateConvention(template: TakeoffTemplate): string {
  const lines = [
    `# Spaltenkonvention — ${template.meta.title}`,
    '',
    'Lege diese eigenen Spalten in deinem Messwerkzeug an (Bluebeam: eigene',
    'Spalten; QGIS: Attribute). Namen genau so schreiben, dann passt der Export',
    'ohne Nacharbeit.',
    '',
  ];
  for (const field of template.fields) {
    lines.push(`${field.label}${field.unit ? ` [${field.unit}]` : ''}`);
  }
  lines.push('', `# ${markerLine(template.meta)}`, '');
  return lines.join('\n');
}

/** Rows of a file, as the importer produces them. */
type Rows = readonly (readonly string[])[];

export interface RecognisedTemplate {
  version: string;
  module: string;
  ruleStamp: string;
  rulesConfirmed: boolean;
  /** The line it was read from, for the log. */
  line: string;
}

/**
 * The marker line split into [marker, version, module, …], for both spellings:
 * `# lv-studio-Vorlage gbn-vorlage/1 · flaechen · …` and the older
 * `# growbyneed-Vorlage · gbn-vorlage/1 · flaechen · …`. A line of another family member
 * (`# lv-studio-Vorlage wandler/1 · …`) is not a takeoff template and gives `null`.
 */
function templateParts(first: string): string[] | null {
  const parts = first.split('·').map((part) => part.trim());
  if (first.startsWith(LEGACY_TEMPLATE_MARKER)) return parts;
  const head = /^# lv-studio-Vorlage (gbn-vorlage\/\S+)$/.exec(parts[0] ?? '');
  if (!head) return null;
  return [TEMPLATE_MARKER, head[1] as string, ...parts.slice(1)];
}

/**
 * Was this file produced from one of our templates?
 *
 * If so, the columns are known and nothing has to be guessed — the mapping
 * problem simply does not arise for this route.
 */
export function recogniseTemplate(rows: Rows): RecognisedTemplate | null {
  for (const row of rows.slice(0, 6)) {
    const first = (row[0] ?? '').trim();
    const parts = templateParts(first);
    if (!parts) continue;
    const stamp = parts.find((part) => part.startsWith('Regelstand '));
    return {
      version: parts[1] ?? TEMPLATE_VERSION,
      module: parts[2] ?? '',
      ruleStamp: stamp ? stamp.slice('Regelstand '.length) : '',
      rulesConfirmed: !first.includes('UNBESTÄTIGT'),
      line: first,
    };
  }
  return null;
}

/**
 * The mapping a template header implies.
 *
 * Marked `profile`, because it was not guessed — it was written by this app
 * and filled in by a human who had the instruction sheet.
 */
export function mappingFromTemplate(
  template: TakeoffTemplate,
  header: readonly string[],
): ColumnMapping[] {
  const byLabel = new Map(
    template.fields.map((field) => [
      (field.unit ? `${field.label} [${field.unit}]` : field.label).toLowerCase(),
      field.field,
    ]),
  );
  return header.map((column) => {
    const field = byLabel.get(column.trim().toLowerCase());
    return field
      ? { column, field, confidence: 'profile' as const }
      : { column, field: '', confidence: 'none' as const };
  });
}

/** Lines a filled-in template carries that are not data. */
export function stripTemplateComments(rows: Rows): string[][] {
  return rows.filter((row) => !(row[0] ?? '').trim().startsWith('#')).map((row) => [...row]);
}

/** A short, stable fingerprint of the rule values in force. */
export function ruleStamp(values: readonly { key: string; value: string }[]): string {
  const text = values.map((entry) => `${entry.key}=${entry.value}`).join('|');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) | 0;
  }
  return (hash >>> 0).toString(36);
}
