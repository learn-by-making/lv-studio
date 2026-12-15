import type { OzMask } from '@lv-studio/lv-model';
import { titlePosition } from '@lv-studio/rueckimport';
import {
  type ApplicationNote,
  type ExchangeProcess,
  AVA_FORMAT,
  AVA_PHASES,
  AVA_PROGRAMS,
  type AvaPhase,
  type AvaProgramProfile,
  type AvaProgram,
  type AvaProtocolData,
  type AvaReference,
  type ReferenceCandidate,
  type Experience,
  type AvaResult,
  gaebNoteFor,
  EXPORTER_VERSIONS,
  LEADING_SYSTEMS,
  type LeadingSystem,
  PROFILE_FORMAT,
  type AvaWhen,
  type AvaAssignment,
} from './types.js';

/**
 * The exchange log (`Projektstapel.werkzeuge.ava`): profiles, records, the
 * planner's assignments, what was applied.
 *
 * Records are **append-only**: there is no function that edits or removes one.
 * A correction — „this X84 answers the other dispatch“ — is a new `Zuordnung`,
 * and the last one for an import wins; the record keeps what was found
 * automatically. Every function is pure and returns a new log.
 */

/* ---------------------------------------------------------------- profiles */

const PROFILE_IDS: Record<AvaProgram, string> = {
  'ORCA AVA': 'orca-ava',
  California: 'california',
  iTWO: 'itwo',
  Nevaris: 'nevaris',
  RIB: 'rib',
  Sidoun: 'sidoun',
  andere: 'andere',
};

/**
 * One profile per program name, with nothing filled in: no version, no phases,
 * no mask, **no experiences**. What an import into one of them does is the
 * office's to write down, not something this app ships.
 */
export function standardProfile(): AvaProgramProfile[] {
  return AVA_PROGRAMS.map((program) => ({
    id: PROFILE_IDS[program],
    name: program,
    programm: program,
    gaebVersion: null,
    phasen: [],
    ozMaske: null,
    notizen: '',
    erfahrungen: [],
  }));
}

export function newProtocol(): AvaProtocolData {
  return {
    format: AVA_FORMAT,
    profile: standardProfile(),
    vorgaenge: [],
    zuordnungen: [],
    anwendungen: [],
    einstellungen: { prueflisteBlockiert: false },
  };
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/**
 * Read a stored log. Missing lists are empty (an older or partial file stays
 * readable); a different format is refused, never repaired.
 */
export function readProtocol(raw: unknown): AvaResult<AvaProtocolData> {
  if (raw === undefined || raw === null) return { ok: true, wert: newProtocol() };
  if (!isObject(raw)) return { ok: false, grund: 'AVA-Protokoll ist kein Objekt.' };
  if (raw.format !== AVA_FORMAT) {
    return {
      ok: false,
      grund: `AVA-Protokoll im Format „${String(raw.format)}“ — gelesen wird ${AVA_FORMAT}.`,
    };
  }
  const list = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);
  const settings = isObject(raw.einstellungen) ? raw.einstellungen : {};
  const profile = list<AvaProgramProfile>(raw.profile);
  return {
    ok: true,
    wert: {
      format: AVA_FORMAT,
      profile: profile.length > 0 ? profile : standardProfile(),
      vorgaenge: list<ExchangeProcess>(raw.vorgaenge),
      zuordnungen: list<AvaAssignment>(raw.zuordnungen),
      anwendungen: list<ApplicationNote>(raw.anwendungen),
      einstellungen: {
        prueflisteBlockiert: settings.prueflisteBlockiert === true,
        ...((LEADING_SYSTEMS as readonly unknown[]).includes(settings.fuehrend)
          ? { fuehrend: settings.fuehrend as LeadingSystem }
          : {}),
      },
    },
  };
}

function maskValid(m: OzMask | null): boolean {
  if (m === null) return true;
  return Array.isArray(m.headings) && m.headings.length >= 1 && [...m.headings, m.position, m.step].every((n) => Number.isInteger(n) && n > 0);
}

/** Insert or replace a profile's settings. The experiences of an existing profile are kept as they are. */
export function setProfile(p: AvaProtocolData, profileEntry: AvaProgramProfile): AvaResult<AvaProtocolData> {
  if (!profileEntry.id.trim()) return { ok: false, grund: 'Profil ohne Kennung.' };
  if (!profileEntry.name.trim()) return { ok: false, grund: 'Profil ohne Namen.' };
  if (!(AVA_PROGRAMS as readonly string[]).includes(profileEntry.programm)) {
    return { ok: false, grund: `„${profileEntry.programm}“ ist keines der Programme der Liste.` };
  }
  if (
    profileEntry.gaebVersion !== null &&
    !(EXPORTER_VERSIONS as readonly string[]).includes(profileEntry.gaebVersion)
  ) {
    return {
      ok: false,
      grund: `GAEB ${profileEntry.gaebVersion} schreibt der Exporter nicht (möglich: ${EXPORTER_VERSIONS.join(', ')}).`,
    };
  }
  const foreign = profileEntry.phasen.filter((x) => !(AVA_PHASES as readonly string[]).includes(x));
  if (foreign.length > 0) return { ok: false, grund: `Unbekannte Phase: ${foreign.join(', ')}.` };
  if (!maskValid(profileEntry.ozMaske)) {
    return { ok: false, grund: 'OZ-Maske: Stellen und Schrittweite als ganze Zahlen über 0.' };
  }
  const old = p.profile.find((x) => x.id === profileEntry.id);
  const fresh: AvaProgramProfile = { ...profileEntry, erfahrungen: old ? old.erfahrungen : [] };
  return {
    ok: true,
    wert: {
      ...p,
      profile: old ? p.profile.map((x) => (x.id === profileEntry.id ? fresh : x)) : [...p.profile, fresh],
    },
  };
}

/** Append one line to a profile's compatibility table. Lines are never edited or removed. */
export function recordExperience(
  p: AvaProtocolData,
  profileId: string,
  e: Omit<Experience, 'id' | 'wer' | 'am'> & { am?: string },
  when: AvaWhen,
): AvaResult<AvaProtocolData> {
  const profileEntry = p.profile.find((x) => x.id === profileId);
  if (!profileEntry) return { ok: false, grund: `Kein AVA-Profil „${profileId}“.` };
  if (!e.text.trim()) return { ok: false, grund: 'Erfahrung ohne Text.' };
  const n = p.profile.reduce((s, x) => s + x.erfahrungen.length, 0) + 1;
  const entry: Experience = {
    id: `erf-${n}`,
    am: e.am ?? when.jetzt,
    wer: when.wer ?? 'planer',
    text: e.text.trim(),
    ...(e.phase ? { phase: e.phase } : {}),
    ...(e.gaebVersion ? { gaebVersion: e.gaebVersion } : {}),
    ...(e.programmVersion ? { programmVersion: e.programmVersion } : {}),
  };
  return {
    ok: true,
    wert: {
      ...p,
      profile: p.profile.map((x) =>
        x.id === profileId ? { ...x, erfahrungen: [...x.erfahrungen, entry] } : x,
      ),
    },
  };
}

/* ----------------------------------------------------------------- records */

export type NewProcess = Omit<ExchangeProcess, 'id' | 'nr' | 'hinweis' | 'bezug'> & {
  /** For an import: every OZ of the file, for finding the dispatch it answers. */
  dateiOz?: readonly string[];
};

function time(at: string): number | null {
  const t = Date.parse(at);
  return Number.isNaN(t) ? null : t;
}

function normalName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(fiktiv\)/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function ozQuantity(oz: readonly string[]): Set<string> {
  return new Set(oz.map((x) => titlePosition(x) ?? x.trim()));
}

/** Share of OZ two dispatches must have in common to be a candidate (Jaccard). A placeholder, not a rule from anywhere. */
export const REFERENCE_MIN_SHARE = 0.5;

/**
 * Which dispatch an import answers: same Gewerk (where both know it), sent no
 * later than the import, at least half of the OZ in common. Among those the
 * name decides, then the OZ share, then the date — and two candidates the date
 * cannot separate are **mehrdeutig**: no Bezug, both named.
 */
export function findReference(
  p: AvaProtocolData,
  on: { am: string; gewerk: string | null; lvName: string; dateiOz: readonly string[] },
): AvaReference {
  const file = ozQuantity(on.dateiOz);
  const tIn = time(on.am);
  const candidates: (ReferenceCandidate & { t: number | null })[] = [];
  const tooLate: string[] = [];
  for (const v of p.vorgaenge) {
    if (v.richtung !== 'aus') continue;
    if (on.gewerk && v.gewerk && v.gewerk !== on.gewerk) continue;
    const t = time(v.am);
    if (tIn !== null && t !== null && t > tIn) {
      tooLate.push(`Vorgang ${v.nr}: ${v.datei}`);
      continue;
    }
    const dispatched = ozQuantity(v.lvFassung?.positionen.map((f) => f.oz) ?? []);
    const intersection = [...file].filter((x) => dispatched.has(x)).length;
    const merged = new Set([...file, ...dispatched]).size;
    const ozShare = merged === 0 ? 0 : Math.round((intersection / merged) * 1000) / 1000;
    if (ozShare < REFERENCE_MIN_SHARE) continue;
    candidates.push({
      exportId: v.id,
      ozAnteil: ozShare,
      nameGleich: normalName(v.lvName) !== '' && normalName(v.lvName) === normalName(on.lvName),
      am: v.am,
      t,
    });
  }
  const withoutT = candidates.map(({ t: _t, ...k }) => k);
  if (candidates.length === 0) {
    return {
      exportId: null,
      sicherheit: 'keiner',
      grund:
        tooLate.length > 0
          ? `Kein Versand vor dieser Datei passt (${tooLate.join(', ')} später versandt).`
          : `Kein Versand mit mindestens ${REFERENCE_MIN_SHARE * 100} % gleicher OZ.`,
      kandidaten: [],
    };
  }
  const rank = (k: (typeof candidates)[number]) => (k.nameGleich ? 1 : 0) * 10 + k.ozAnteil;
  const best = Math.max(...candidates.map(rank));
  const peak = candidates.filter((k) => Math.abs(rank(k) - best) < 1e-9);
  // A dispatch as the planner knows it: its number and file, never the internal id.
  const shown = (id: string) => {
    const v = p.vorgaenge.find((x) => x.id === id);
    return v ? `Vorgang ${v.nr}: ${v.datei}` : id;
  };
  const name = (k: ReferenceCandidate) =>
    `${shown(k.exportId)} (${Math.round(k.ozAnteil * 100)} % gleiche OZ${k.nameGleich ? ', gleicher Name' : ''})`;
  if (peak.length === 1) {
    const k = peak[0] as (typeof candidates)[number];
    return {
      exportId: k.exportId,
      sicherheit: 'eindeutig',
      grund: `Antwort auf ${name(k)}.`,
      kandidaten: withoutT,
    };
  }
  const dated = peak.filter((k) => k.t !== null).sort((a, b) => (b.t ?? 0) - (a.t ?? 0));
  const firstOne = dated[0];
  const secondOne = dated[1];
  if (
    firstOne &&
    dated.length === peak.length &&
    (secondOne === undefined || (firstOne.t ?? 0) > (secondOne.t ?? 0))
  ) {
    return {
      exportId: firstOne.exportId,
      sicherheit: 'nach Datum',
      grund: `Mehrere Versände passen gleich gut (${peak.map(name).join('; ')}) — der letzte vor der Datei gewählt: ${shown(firstOne.exportId)}. Bitte prüfen.`,
      kandidaten: withoutT,
    };
  }
  return {
    exportId: null,
    sicherheit: 'mehrdeutig',
    grund: `Mehrere Versände passen gleich gut und das Datum trennt sie nicht (${peak.map(name).join('; ')}) — bitte von Hand zuordnen.`,
    kandidaten: withoutT,
  };
}

/**
 * Append a record. An import finds its Bezug here. The same file (same
 * checksum, same direction) a second time is refused with the earlier record
 * named — not added again, not silently dropped.
 */
export function createProcess(
  p: AvaProtocolData,
  fresh: NewProcess,
): AvaResult<{ protokoll: AvaProtocolData; vorgang: ExchangeProcess }> {
  const same = p.vorgaenge.find(
    (v) => v.richtung === fresh.richtung && v.pruefsumme === fresh.pruefsumme && fresh.pruefsumme !== '',
  );
  if (same) {
    return {
      ok: false,
      grund: `${fresh.datei}: diese Datei ist schon als ${same.id} erfasst (${same.datei}, gleiche Datei-ID).`,
    };
  }
  if (!(AVA_PHASES as readonly string[]).includes(fresh.phase)) {
    return { ok: false, grund: `Unbekannte Phase „${fresh.phase}“.` };
  }
  if (fresh.programm !== null && !p.profile.some((x) => x.id === fresh.programm)) {
    return { ok: false, grund: `Kein AVA-Profil „${fresh.programm}“.` };
  }
  const nr = p.vorgaenge.reduce((m, v) => Math.max(m, v.nr), 0) + 1;
  const { dateiOz: fileOz, ...rest } = fresh;
  const process: ExchangeProcess = {
    ...rest,
    id: `ava-${nr}`,
    nr,
    hinweis: gaebNoteFor(fresh.richtung),
    ...(fresh.richtung === 'ein'
      ? {
          bezug: findReference(p, {
            am: fresh.am,
            gewerk: fresh.gewerk,
            lvName: fresh.lvName,
            dateiOz: fileOz ?? fresh.rueckmeldung?.werte.map((w) => w.oz) ?? [],
          }),
        }
      : {}),
  };
  return { ok: true, wert: { protokoll: { ...p, vorgaenge: [...p.vorgaenge, process] }, vorgang: process } };
}

/** The planner's assignment of an import to a dispatch (or to none). Appended; the last one wins. */
export function setReference(
  p: AvaProtocolData,
  importId: string,
  exportId: string | null,
  reason: string,
  when: AvaWhen,
): AvaResult<AvaProtocolData> {
  const on = p.vorgaenge.find((v) => v.id === importId);
  if (on?.richtung !== 'ein') return { ok: false, grund: `${importId} ist kein Rücklauf.` };
  if (exportId !== null) {
    const outOf = p.vorgaenge.find((v) => v.id === exportId);
    if (outOf?.richtung !== 'aus') return { ok: false, grund: `${exportId} ist kein Versand.` };
  }
  if (!reason.trim()) return { ok: false, grund: 'Bitte einen Grund für die Zuordnung angeben.' };
  const z: AvaAssignment = { importId, exportId, am: when.jetzt, wer: when.wer ?? 'planer', grund: reason };
  return { ok: true, wert: { ...p, zuordnungen: [...p.zuordnungen, z] } };
}

/** The Bezug that counts: the last assignment by hand, else the one found at import. */
export function effectiveReference(p: AvaProtocolData, importId: string): AvaReference | null {
  const on = p.vorgaenge.find((v) => v.id === importId);
  if (on?.richtung !== 'ein') return null;
  const manual = p.zuordnungen.filter((z) => z.importId === importId).at(-1);
  if (manual) {
    return {
      exportId: manual.exportId,
      sicherheit: 'von Hand',
      grund: `Von Hand zugeordnet (${manual.wer}, ${manual.am}): ${manual.grund}`,
      kandidaten: on.bezug?.kandidaten ?? [],
    };
  }
  return on.bezug ?? null;
}

export function noteApplication(
  p: AvaProtocolData,
  note: ApplicationNote,
): AvaResult<AvaProtocolData> {
  const on = p.vorgaenge.find((v) => v.id === note.importId);
  if (on?.richtung !== 'ein') {
    return { ok: false, grund: `${note.importId} ist kein Rücklauf.` };
  }
  return { ok: true, wert: { ...p, anwendungen: [...p.anwendungen, note] } };
}

export function setSettings(
  p: AvaProtocolData,
  e: Partial<AvaProtocolData['einstellungen']>,
): AvaProtocolData {
  return { ...p, einstellungen: { ...p.einstellungen, ...e } };
}

/* ----------------------------------------------------------------- queries */

function later(a: ExchangeProcess, b: ExchangeProcess): number {
  const ta = time(a.am);
  const tb = time(b.am);
  if (ta !== null && tb !== null && ta !== tb) return ta - tb;
  return a.nr - b.nr;
}

/** Records of one Gewerk (`null`/omitted = all), oldest first. */
export function processesFor(p: AvaProtocolData, trade?: string | null): ExchangeProcess[] {
  return p.vorgaenge
    .filter((v) => trade === undefined || trade === null || v.gewerk === trade)
    .sort(later);
}

export function lastDispatch(p: AvaProtocolData, trade?: string | null): ExchangeProcess | null {
  return (
    processesFor(p, trade)
      .filter((v) => v.richtung === 'aus')
      .at(-1) ?? null
  );
}

/** The last import **after** the last dispatch — an older one answers an LV the AVA has since replaced. */
export function lastFeedback(
  p: AvaProtocolData,
  trade?: string | null,
): ExchangeProcess | null {
  const all = processesFor(p, trade);
  const dispatch = all.filter((v) => v.richtung === 'aus').at(-1);
  return (
    all.filter((v) => v.richtung === 'ein' && (!dispatch || later(v, dispatch) >= 0)).at(-1) ??
    null
  );
}

/**
 * Labels as the rest of the app uses them (`rueckimport.PHASEN_NAME`, the
 * exporter's comment) — no name for 81/85 is claimed here.
 */
export function phaseName(phase: AvaPhase): string {
  const names: Record<AvaPhase, string> = {
    X81: 'X81',
    X82: 'X82 (mit Preisen)',
    X83: 'X83 (ohne Preise)',
    X84: 'X84 Angebot',
    X85: 'X85',
    X86: 'X86 Auftrag',
  };
  return names[phase];
}

/* --------------------------------------------------------------------- CSV */

const BOM = '﻿';

/** A CSV cell for German Excel: `;`, quotes doubled, a formula start defused (as `packages/ablage`). */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+@\t\r]/.test(text) || (/^-/.test(text) && !/^-?\d+([.,]\d+)?$/.test(text))) {
    text = `'${text}`;
  }
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const PROTOCOL_COLUMNS = [
  'Nr',
  'Richtung',
  'Datum',
  'Wer',
  'Programm',
  'Phase',
  'GAEB-Version',
  'Datei',
  'Datei-ID (SHA-256 des Dateiinhalts)',
  'Bytes',
  'Gewerk',
  'LV',
  'Empfänger',
  'Anlass',
  'LV-Fassung (SHA-256)',
  'Positionen',
  'Bezug',
  'Bezug Sicherheit',
  'Abweichungen',
  'Angewendet',
  'Hinweis',
] as const;

/** The exchange log as a table for the Ablage: `;`, UTF-8 with BOM, CRLF. */
export function protocolCsv(p: AvaProtocolData, trade?: string | null): string {
  const profileName = (id: string | null) =>
    id === null ? '' : (p.profile.find((x) => x.id === id)?.name ?? id);
  const lines = processesFor(p, trade).map((v) => {
    const reference = v.richtung === 'ein' ? effectiveReference(p, v.id) : null;
    const dev = v.rueckmeldung
      ? v.rueckmeldung.werte.filter((w) => w.felder.length > 0).length +
        v.rueckmeldung.nurInDatei.length
      : null;
    const appl = p.anwendungen.filter((a) => a.importId === v.id);
    return [
      v.nr,
      v.richtung === 'aus' ? 'an AVA' : 'von AVA',
      v.am,
      v.wer,
      profileName(v.programm),
      v.phase,
      v.gaebVersion ?? '',
      v.datei,
      v.pruefsumme,
      v.bytes,
      v.gewerk ?? '',
      v.lvName,
      v.empfaenger ?? '',
      v.anlass,
      v.lvFassung?.pruefsumme ?? '',
      v.lvFassung?.positionen.length ?? v.rueckmeldung?.werte.length ?? '',
      reference?.exportId ?? '',
      reference?.sicherheit ?? '',
      dev ?? '',
      appl.map((a) => `${a.am}: ${a.text}`).join(' | '),
      `${gaebNoteFor(v.richtung)}${v.nachgetragen ? ' · nachgetragen' : ''}`,
    ]
      .map(csvCell)
      .join(';');
  });
  return `${BOM}${[PROTOCOL_COLUMNS.join(';'), ...lines].join('\r\n')}\r\n`;
}

/* ----------------------------------------------------------- profile file */

/** The profiles as a file, to carry the office's compatibility table to the next project. */
export function profilesFile(p: AvaProtocolData): { name: string; text: string } {
  return {
    name: 'AVA-Profile.json',
    text: `${JSON.stringify({ format: PROFILE_FORMAT, profile: p.profile }, null, 2)}\n`,
  };
}

/**
 * Read a profile file. New profiles are added; for a profile that exists, only
 * experience lines it does not have yet are appended (by text and date) and a
 * setting that differs is **reported, not taken** — two tables that disagree
 * are the office's to settle.
 */
export function readProfiles(
  p: AvaProtocolData,
  text: string,
): AvaResult<{ protokoll: AvaProtocolData; meldungen: string[] }> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, grund: 'Keine JSON-Datei.' };
  }
  if (!isObject(raw) || raw.format !== PROFILE_FORMAT || !Array.isArray(raw.profile)) {
    return { ok: false, grund: `Keine Profildatei (${PROFILE_FORMAT}).` };
  }
  const messages: string[] = [];
  let out = p;
  for (const x of raw.profile as AvaProgramProfile[]) {
    if (!isObject(x) || typeof x.id !== 'string') {
      messages.push('Ein Eintrag ohne Kennung wurde übersprungen.');
      continue;
    }
    const da = out.profile.find((y) => y.id === x.id);
    if (!da) {
      const r = setProfile(out, { ...x, erfahrungen: [] });
      if (!r.ok) {
        messages.push(`${x.id}: ${r.grund}`);
        continue;
      }
      out = r.wert;
      out = {
        ...out,
        profile: out.profile.map((y) =>
          y.id === x.id ? { ...y, erfahrungen: [...(x.erfahrungen ?? [])] } : y,
        ),
      };
      messages.push(`${x.name}: neu aufgenommen.`);
      continue;
    }
    const deviating = (['gaebVersion', 'phasen', 'ozMaske', 'notizen'] as const).filter(
      (k) => JSON.stringify(da[k]) !== JSON.stringify(x[k]),
    );
    if (deviating.length > 0) {
      messages.push(
        `${da.name}: ${deviating.join(', ')} weicht ab — nicht übernommen, bitte von Hand entscheiden.`,
      );
    }
    const known = new Set(da.erfahrungen.map((e) => `${e.am}|${e.text}`));
    const fresh = (x.erfahrungen ?? []).filter((e) => !known.has(`${e.am}|${e.text}`));
    if (fresh.length > 0) {
      const start = out.profile.reduce((s, y) => s + y.erfahrungen.length, 0);
      const withId = fresh.map((e, i) => ({ ...e, id: `erf-${start + i + 1}` }));
      out = {
        ...out,
        profile: out.profile.map((y) =>
          y.id === da.id ? { ...y, erfahrungen: [...y.erfahrungen, ...withId] } : y,
        ),
      };
      messages.push(`${da.name}: ${fresh.length} Erfahrung(en) ergänzt.`);
    }
  }
  return { ok: true, wert: { protokoll: out, meldungen: messages } };
}
