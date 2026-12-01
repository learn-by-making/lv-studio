/**
 * Reference LVs (several LVs to take positions from): instead of one second LV a list of LVs to read beside the own one — the LV of
 * another Spur of this project (as the second window showed it), or a file loaded only to read
 * (GAEB X81–X83, X84/X86 through the Rückimport adapter, a `.gbn` project, every Spur of an
 * `.lvstudio`, `.lvprojekt`). A reference is never written and never merged: it is read, compared by OZ with the
 * open LV (`vergleicheMitOffen`) and pinned from.
 *
 * Kept **per browser, like the second LV and the pins**: the list (`ReferenzEintrag`) by the app in
 * its local storage, a file's read positions here in IndexedDB (`referenzInhaltSichern`). Nothing
 * of it goes into the project file — the project format stays as it is (no gbn bump). A browser
 * that has the old choice of the second LV and no list yet starts with exactly that one reference
 * (`referenzenStart`).
 */
import { parseProject } from '@lv-studio/core';
import { importGaeb } from '@lv-studio/gaeb';
import type { Position, Project } from '@lv-studio/lv-model';
import { readX84X86AsLv } from '@lv-studio/rueckimport';
import { fileKind, parse as parseStapel, trackTitle } from '@lv-studio/stapel';
import { gaebOldHint } from './m3/quality.js';
import { idbDelete, idbGet, idbPut, STORE_AUTOSAVE } from './storage/idb.js';
import type { LvSource } from './zweites-lv.js';

/** What a file reference holds: the positions as read, and for GAEB X81–X83 the file text (to load it as a Vorlage). */
export interface ReferenceContent {
  positionen: Position[];
  titelListe: Project['titles'];
  /** The GAEB text, only where `importGaebFile(…, 'vorlage')` reads it the same way (X81–X83). */
  gaebText?: string;
}

/** `spur`: the id of a Spur, `dieses` (the open LV once more) or `vorschlag` (the LV that belongs next to the open Spur). */
export const REFERENCE_PROPOSAL = 'vorschlag';

export type ReferenceEntry =
  | { id: string; art: 'spur'; spur: string; /** Own name; `null` = the Spur's title. */ name: string | null }
  | { id: string; art: 'datei'; name: string; datei: string; /** `X83`, `gbn`, `lvprojekt` … */ format: string; hinweise: string[] };

export interface References {
  eintraege: ReferenceEntry[];
  /** The reference shown; `null` = the first. */
  aktiv: string | null;
}

/** A browser that kept the old second-LV choice (`zweitesQuelle`) and no list yet: exactly that one reference. */
export function referencesStart(oldSource: string | null): References {
  return { eintraege: [{ id: 'r1', art: 'spur', spur: oldSource ?? REFERENCE_PROPOSAL, name: null }], aktiv: 'r1' };
}

/** Read what was kept; `null` when nothing (or nothing usable) was kept, so the caller starts from the old choice. */
export function referencesRead(raw: unknown): References | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as { eintraege?: unknown; aktiv?: unknown };
  if (!Array.isArray(o.eintraege)) return null;
  const entries: ReferenceEntry[] = [];
  for (const e of o.eintraege) {
    if (!e || typeof e !== 'object') continue;
    const x = e as Record<string, unknown>;
    if (typeof x.id !== 'string' || entries.some((y) => y.id === x.id)) continue;
    if (x.art === 'spur' && typeof x.spur === 'string')
      entries.push({ id: x.id, art: 'spur', spur: x.spur, name: typeof x.name === 'string' ? x.name : null });
    else if (x.art === 'datei' && typeof x.datei === 'string')
      entries.push({
        id: x.id,
        art: 'datei',
        name: typeof x.name === 'string' && x.name.trim() ? x.name : x.datei,
        datei: x.datei,
        format: typeof x.format === 'string' ? x.format : '',
        hinweise: Array.isArray(x.hinweise) ? x.hinweise.filter((h): h is string => typeof h === 'string') : [],
      });
  }
  const active = typeof o.aktiv === 'string' && entries.some((e) => e.id === o.aktiv) ? o.aktiv : null;
  return { eintraege: entries, aktiv: active };
}

/**
 * A fresh id, never one used before in this browser (time-based): a pin from a removed reference
 * must not land on a new one that happens to get the same id.
 */
export function newReferenceId(r: References, now: number = Date.now()): string {
  let n = now;
  while (r.eintraege.some((e) => e.id === `r${n.toString(36)}`)) n++;
  return `r${n.toString(36)}`;
}

/* ---------- Reading a file ---------- */

export interface ReadReferenceLv {
  name: string;
  format: string;
  hinweise: string[];
  inhalt: ReferenceContent;
}

export type ReferenceRead = { ok: true; lvs: ReadReferenceLv[] } | { ok: false; grund: string };

const withoutEnding = (file: string) => file.replace(/\.[^.]+$/, '') || file;

/**
 * A file → the LVs it holds, through the readers the app has (never a new one): GAEB X81–X83
 * (`importGaeb`), X84/X86 (`leseX84X86AlsLv`, the Rückimport adapter), a `.gbn` (`parseProject`)
 * and every Spur with an LV of an `.lvprojekt`. GAEB 90/2000 and `lvstudio-lv/1` are named and
 * refused. Never throws.
 */
export function referenceLvRead(file: string, text: string): ReferenceRead {
  const old = gaebOldHint(file, text);
  if (old) return { ok: false, grund: `${file}: ${old}` };
  try {
    if (text.trimStart().startsWith('{')) return jsonRead(file, text);
    const x = readX84X86AsLv(text, file);
    const lv = x?.lv ?? importGaeb(text, file);
    // A position the file has no quantity for carries 0 as a placeholder of the model; the mark
    // says it is missing, so the reference shows „fehlt“ and never a 0 (decision 0023).
    const withoutQuantity = new Set(lv.missingQuantity);
    const positions = lv.positions.map((p) => (withoutQuantity.has(p.key) ? { ...p, quantityMissing: true } : p));
    if (lv.positions.length === 0) return { ok: false, grund: `${file}: keine Positionen in der Datei.` };
    return {
      ok: true,
      lvs: [
        {
          name: withoutEnding(file),
          format: `X${x?.phase ?? lv.phase}`,
          hinweise: [...(x ? [x.hinweis] : []), ...lv.warnings],
          inhalt: { positionen: positions, titelListe: lv.titles, ...(x ? {} : { gaebText: text }) },
        },
      ],
    };
  } catch (e) {
    return { ok: false, grund: `${file}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

function jsonRead(file: string, text: string): ReferenceRead {
  const kind = fileKind(text);
  if (kind === 'gbn') {
    const p = parseProject(text);
    if (p.positions.length === 0) return { ok: false, grund: `${file}: das Projekt hat kein LV.` };
    return { ok: true, lvs: [{ name: p.name?.trim() || withoutEnding(file), format: 'gbn', hinweise: [], inhalt: { positionen: p.positions, titelListe: p.titles } }] };
  }
  if (kind === 'lvstudio') {
    const stack = parseStapel(text);
    const lvs: ReadReferenceLv[] = [];
    for (const s of stack.tracks) {
      if (s.content === undefined) continue;
      const p = parseProject(JSON.stringify(s.content));
      if (p.positions.length === 0) continue;
      lvs.push({ name: `${stack.name} · ${trackTitle(stack, s)}`, format: 'lvprojekt', hinweise: [], inhalt: { positionen: p.positions, titelListe: p.titles } });
    }
    return lvs.length > 0 ? { ok: true, lvs } : { ok: false, grund: `${file}: kein Workflow mit einem LV.` };
  }
  let format: unknown;
  try {
    format = (JSON.parse(text) as { format?: unknown }).format;
  } catch {
    format = undefined;
  }
  if (format === 'lvstudio-lv/1')
    return { ok: false, grund: `${file}: lvstudio-lv/1 ist das Ausgabeformat für andere Werkzeuge; LV-Studio liest es noch nicht. Bitte die .gbn, das .lvprojekt oder eine GAEB-Datei laden.` };
  return { ok: false, grund: `${file}: weder GAEB noch ein LV-Studio-Projekt (.gbn, .lvstudio, .lvprojekt).` };
}

/* ---------- Resolving the list ---------- */

export type ReferenceProblem = { art: 'spur-fehlt' } | { art: 'inhalt-fehlt' } | { art: 'unlesbar'; grund: string };

export interface ResolvedReference {
  eintrag: ReferenceEntry;
  /** The own name, else the Spur's title (for `vorschlag` the proposed Spur's). */
  name: string;
  positionen: Position[];
  titelListe: Project['titles'];
  problem: ReferenceProblem | null;
  /** The `quelle` a pin from it carries: the Spur id (`dieses` for the open LV), `ref:<id>` for a file. */
  anheftQuelle: string;
  /** `true` for the open LV shown once more: nothing to compare with. */
  istDieses: boolean;
  /** `vorschlag` and found: the label says that it follows the open Spur. */
  vorgeschlagen: boolean;
}

export const referenceSource = (id: string): string => `ref:${id}`;

/** The list with its positions: Spuren from `lvQuellen` (live), files from what was loaded (`inhalte`). */
export function referencesResolve(
  r: References,
  sources: readonly LvSource[],
  proposal: string,
  contents: Readonly<Record<string, ReferenceContent | undefined>>,
): ResolvedReference[] {
  return r.eintraege.map((e): ResolvedReference => {
    if (e.art === 'datei') {
      const content = contents[e.id];
      return {
        eintrag: e,
        name: e.name,
        positionen: content?.positionen ?? [],
        titelListe: content?.titelListe ?? [],
        problem: content ? null : { art: 'inhalt-fehlt' },
        anheftQuelle: referenceSource(e.id),
        istDieses: false,
        vorgeschlagen: false,
      };
    }
    const id = e.spur === REFERENCE_PROPOSAL ? proposal : e.spur;
    const q = sources.find((x) => x.id === id);
    if (!q)
      return { eintrag: e, name: e.name ?? e.spur, positionen: [], titelListe: [], problem: { art: 'spur-fehlt' }, anheftQuelle: e.spur, istDieses: false, vorgeschlagen: false };
    return {
      eintrag: e,
      name: e.name ?? q.title,
      positionen: q.positions,
      titelListe: q.titleList,
      problem: q.problem ? { art: 'unlesbar', grund: q.problem } : null,
      anheftQuelle: q.id,
      istDieses: q.id === 'dieses',
      vorgeschlagen: e.spur === REFERENCE_PROPOSAL && q.id !== 'dieses',
    };
  });
}

/* ---------- Adopting into the own LV: only the existing path ---------- */

/**
 * The Übernehmen block (`uebernehmen-bewerten`) that holds a file of this name, if any: a position
 * of the reference can then be marked „übernehmen" there (`vorlageMarkieren`) and comes into the
 * LV through the block and the core's merge — the only way template positions reach the LV. A
 * reference adds no second way.
 */
export function adoptBlockFor(
  s: { workflow: { blocks: readonly { id: string; definition: string; config: Record<string, unknown> }[] }; blockFiles: Readonly<Record<string, readonly { name: string }[]>> },
  file: string,
): { instanceId: string; markiert: (key: string) => string | null } | null {
  const b = s.workflow.blocks.find((x) => x.definition === 'uebernehmen-bewerten' && (s.blockFiles[x.id] ?? []).some((d) => d.name === file));
  if (!b) return null;
  const entries = ((b.config.auswahl as { eintraege?: readonly { vorlage: string; key: string; entscheidung: string }[] } | undefined)?.eintraege ?? []);
  return {
    instanceId: b.id,
    markiert: (key) => entries.find((x) => x.vorlage === file && x.key === key)?.entscheidung ?? null,
  };
}

/* ---------- Kept in the browser ---------- */

const contentKey = (id: string) => `referenz-lv:${id}`;

/** Keep a file reference's positions (IndexedDB); `false` = not kept (no IndexedDB here), it lives until reload. */
export function referenceContentSave(id: string, content: ReferenceContent): Promise<boolean> {
  return idbPut(STORE_AUTOSAVE, content, contentKey(id));
}

export function referenceContentLoad(id: string): Promise<ReferenceContent | null> {
  return idbGet<ReferenceContent>(STORE_AUTOSAVE, contentKey(id));
}

export function referenceContentDelete(id: string): Promise<void> {
  return idbDelete(STORE_AUTOSAVE, contentKey(id));
}
