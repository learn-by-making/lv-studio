/**
 * Sharing: export a definition as `<id>-<version>.lvbaustein.json`, import it
 * through a review page.
 *
 * The review says what the block reads, what it produces, which parts it has
 * — and that it contains no program code, which is true by construction:
 * the format has no field that is evaluated. **Confirmation does not travel**:
 * a factor the sending office confirmed comes in unconfirmed (and `planer`
 * becomes `eigene`, the own-settings source); they stood behind the number for their projects.
 */
import { conditionsSentence } from './condition.js';
import {
  BLOCK_ENDING,
  readBlock,
  writeBlock,
  type OwnBlock,
  type Licence,
  type Visibility,
  PART_LABEL,
} from './format.js';
import { ingestStatus } from './register.js';

/* ---------------- sharing level in words (0043, „Teilen in drei Stufen") ---------------- */

/** The short label of a level. */
export const VISIBILITY_TEXT: Readonly<Record<Visibility, string>> = {
  privat: 'privat',
  team: 'team',
  oeffentlich: 'öffentlich',
};

/** What a level means, in one line. */
export const VISIBILITY_EXPLANATION: Readonly<Record<Visibility, string>> = {
  privat: 'nur für mich, nur in diesem Browser',
  team: 'für das eigene Team oder Büro, über einen gemeinsamen Ordner (12_Bausteine)',
  oeffentlich:
    'für alle; wird über GitHub geteilt (öffentliches Repository für LV-Studio-Bausteine, Einreichen per Pull Request, eine zweite Person prüft) — LV-Studio sendet nichts selbst',
};

export const LICENCE_TEXT: Readonly<Record<Licence, string>> = {
  'Apache-2.0': 'Apache-2.0 (frei nutzbar und änderbar, mit Hinweis auf die Herkunft)',
  'CC0-1.0': 'CC0-1.0 (gemeinfrei, keine Bedingungen)',
  'CC-BY-4.0': 'CC-BY-4.0 (frei nutzbar mit Namensnennung)',
};

export const PRIVATE_HINT = 'privat — nur für mich, nicht zum Weitergeben gedacht';

/** A definition without `teilen` is private. */
export function visibilityOf(b: Pick<OwnBlock, 'teilen'>): Visibility {
  return b.teilen?.sichtbarkeit ?? 'privat';
}

/** What the review page says about the sharing level of a received file. */
export function visibilitySentence(b: Pick<OwnBlock, 'teilen'>): string {
  const s = visibilityOf(b);
  if (s === 'privat') return PRIVATE_HINT;
  return `${VISIBILITY_TEXT[s]} — ${VISIBILITY_EXPLANATION[s]}`;
}

export function blockFileName(b: Pick<OwnBlock, 'id' | 'version'>): string {
  return `${b.id}-${b.version}${BLOCK_ENDING}`;
}

export function exportBlock(b: OwnBlock): { name: string; content: string } {
  return { name: blockFileName(b), content: writeBlock(b) };
}

/** Every factor unconfirmed; a planner's value becomes an own-settings value (`eigene`). */
export function resetConfirmation(b: OwnBlock): {
  block: OwnBlock;
  reset: string[];
} {
  const reset: string[] = [];
  const parts = b.teile.map((t) => {
    if (t.art !== 'faktor') return t;
    if (t.faktor.confirmed) reset.push(t.faktor.label);
    return {
      ...t,
      faktor: {
        ...t.faktor,
        confirmed: false,
        source: t.faktor.source === 'planer' ? ('eigene' as const) : t.faktor.source,
      },
    };
  });
  return { block: { ...b, teile: parts }, reset };
}

export const NO_CODE =
  'Enthält keinen Programmcode. Der Baustein besteht nur aus Spaltenzuordnung, Bedingungen (vergleichen, enthalten, Bereich, angegeben/fehlt) und Textvorlagen mit {Spalte}; nichts darin wird ausgeführt.';

const PORT_TEXT: Record<string, string> = {
  list: 'eine Tabelle (Liste)',
  rooms: 'eine Raumliste',
  positions: 'LV-Positionen (als Vorschläge, das LV setzt der LV-Baustein zusammen)',
  findings: 'Befunde (ändert nichts)',
};

export interface ImportCheck {
  ok: true;
  baustein: OwnBlock;
  titel: string;
  von: string;
  liest: string[];
  /** Columns the block looks for (field → headings). */
  spalten: string[];
  erzeugt: string[];
  teile: { nummer: number; titel: string; beschreibung: string }[];
  keinCode: string;
  /** Factors that came confirmed and are now unconfirmed. */
  unbestaetigt: string[];
  /** Product columns the sender ticked — their names would reach the text. */
  produktNamen: string[];
  status: 'neu' | 'update' | 'gleich' | 'aelter' | 'konflikt';
  statusText: string;
  /** Sharing level of the received file (absent = privat). */
  sichtbarkeit: Visibility;
  /** „privat — nicht zum Weitergeben gedacht" and the like. */
  sichtbarkeitText: string;
  /** Licence in words, null when none is set. */
  lizenz: string | null;
  schlagworte: string[];
  gewerke: string[];
  /** Whether „Übernehmen" is possible (neu, update). */
  uebernehmbar: boolean;
}

function partDescription(t: OwnBlock['teile'][number]): string {
  switch (t.art) {
    case 'spalten':
      return t.felder.map((f) => `${f.feld}${f.pflicht ? ' (Pflicht)' : ''}`).join(', ');
    case 'filter':
      return `behält Zeilen, wo ${conditionsSentence(t.bedingungen, t.verknuepfung)}${t.unklarMitnehmen ? '; unklare werden mitgenommen' : ''}`;
    case 'regeln':
      return t.regeln
        .map((r, i) => `${r.name ?? `Regel ${i + 1}`}: ${conditionsSentence(r.wenn)}`)
        .join(' · ');
    case 'vorlage':
      return `Kurztext „${t.kurztext.split('\n')[0] ?? ''}“${t.produktNennen?.length ? `; Produktnamen angehakt: ${t.produktNennen.join(', ')}` : ''}`;
    case 'gruppieren':
      return t.spalten.length === 0
        ? 'fasst nichts zusammen'
        : `fasst zusammen nach ${t.spalten.join(', ')}`;
    case 'faktor':
      return `${t.ziel} = ${t.spalte} × ${t.faktor.label} (${t.faktor.value === null ? 'leer' : `${t.faktor.value} ${t.faktor.unit}`}, unbestätigt)`;
    case 'pruefen':
      return t.pruefungen.map((p) => `${p.name}: ${conditionsSentence(p.wenn)}`).join(' · ');
  }
}

/** The review page for an imported file. A file that does not read is refused with every reason. */
export function checkImport(
  text: string,
  library: readonly OwnBlock[],
): ImportCheck | { ok: false; error: string; reasons: string[] } {
  const r = readBlock(text);
  if (!r.ok) return r;
  const { block, reset } = resetConfirmation(r.block);
  const s = ingestStatus(library, block);
  const columnsPart = block.teile.find((t) => t.art === 'spalten');
  const template = block.teile.find((t) => t.art === 'vorlage');
  return {
    ok: true,
    baustein: block,
    titel: `${block.name} v${block.version}`,
    von: `${block.autor}${block.buero ? `, ${block.buero}` : ''}`,
    liest: block.eingaenge.map((e) => PORT_TEXT[e] ?? e),
    spalten: columnsPart ? columnsPart.felder.map((f) => `${f.feld} ← ${f.ueberschriften.join(' / ')}`) : [],
    erzeugt: block.ausgaenge.map((a) => PORT_TEXT[a] ?? a),
    teile: block.teile.map((t, i) => ({
      nummer: i + 1,
      titel: PART_LABEL[t.art],
      beschreibung: partDescription(t),
    })),
    keinCode: NO_CODE,
    unbestaetigt: reset,
    produktNamen: template?.produktNennen ?? [],
    status: s.status,
    statusText: s.text,
    sichtbarkeit: visibilityOf(block),
    sichtbarkeitText: visibilitySentence(block),
    lizenz: block.teilen?.lizenz ? LICENCE_TEXT[block.teilen.lizenz] : null,
    schlagworte: block.teilen?.schlagworte ?? [],
    gewerke: block.teilen?.gewerke ?? [],
    uebernehmbar: s.status === 'neu' || s.status === 'update',
  };
}
