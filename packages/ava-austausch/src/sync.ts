import {
  compareOz,
  isUnlocked,
  longTextOf,
  quantityOrNull,
  type Position,
  round2,
  shortTextOf,
} from '@lv-studio/lv-model';
import { type Change, changesAgainst } from './changes.js';
import { textHash } from './fingerprint.js';
import { lastFeedback, lastDispatch, processesFor } from './protocol.js';
import type { DeviationField, ExchangeProcess, AvaProtocolData, ReturnValue } from './types.js';

/**
 * Where each position stands between LV-Studio and the AVA — in words.
 *
 * Six states, one per position, decided in this order (the first that applies):
 *
 * 1. **Konflikt** — the last file from the AVA has a value where the LV holds
 *    a value by hand (or a calculated, locked one). Nothing is overwritten; the
 *    planner decides.
 * 2. **von der AVA zurück mit Abweichung** — the file says something else and
 *    nothing stands in the way; not taken (yet).
 * 3. **übernommen** — the LV carries the AVA's value, taken with the reason
 *    „Rückimport <Datei> (<Phase>)“ (`rueckimportAnwenden`).
 * 4. **seit Versand geändert** — changed after the last dispatch: the AVA does
 *    not know it yet.
 * 5. **versandt, unverändert**.
 * 6. **nur in LV-Studio (noch nicht versandt)**.
 *
 * Only the last import *after* the last dispatch counts: a file answering an
 * LV the AVA has since received again says nothing about the new one.
 * A value the file does not carry is no deviation (silence is not „clear it“).
 */

export const SYNC_STATUS = [
  'konflikt',
  'abweichung',
  'uebernommen',
  'geaendert',
  'versandt',
  'nur-lv-studio',
] as const;
export type SyncStatus = (typeof SYNC_STATUS)[number];

/** The words. A layout shows `wort` (and may add a sign) — never a colour alone. */
export const SYNC_WORD: Readonly<
  Record<SyncStatus, { wort: string; kurz: string; zeichen: string; erklaerung: string }>
> = {
  konflikt: {
    wort: 'Konflikt',
    kurz: 'Konflikt',
    zeichen: '!',
    erklaerung:
      'Die AVA meldet einen anderen Wert, im LV steht ein Wert von Hand oder ein berechneter, gesperrter Wert. Nichts wurde überschrieben — der Planer entscheidet.',
  },
  abweichung: {
    wort: 'von der AVA zurück mit Abweichung',
    kurz: 'Abweichung',
    zeichen: '↩',
    erklaerung:
      'Die letzte Datei aus der AVA sagt etwas anderes als das LV. Übernommen wird nur, was beim Rückimport gewählt wird.',
  },
  uebernommen: {
    wort: 'übernommen',
    kurz: 'übernommen',
    zeichen: '✓',
    erklaerung:
      'Der Wert aus der AVA steht im LV, als Wert von Hand mit dem Grund „Rückimport …“ oder „aus AVA-Rücklauf …“.',
  },
  geaendert: {
    wort: 'seit Versand geändert',
    kurz: 'geändert',
    zeichen: 'Δ',
    erklaerung: 'Nach dem letzten Versand an die AVA geändert — die AVA kennt das noch nicht.',
  },
  versandt: {
    wort: 'versandt, unverändert',
    kurz: 'versandt',
    zeichen: '=',
    erklaerung: 'So, wie es zuletzt an die AVA ging.',
  },
  'nur-lv-studio': {
    wort: 'nur in LV-Studio (noch nicht versandt)',
    kurz: 'nicht versandt',
    zeichen: '○',
    erklaerung: 'Die AVA hat diese Position noch nicht bekommen.',
  },
};

export interface FieldState {
  feld: DeviationField;
  /** The LV's value now, readable. */
  lv: string;
  /** What the AVA's file said, readable (texts: „anders“). */
  ava: string;
  /** The value standing in the way: by hand (with reason) or calculated and locked. */
  sperre?: { art: 'manuell' | 'berechnet'; grund: string; am?: string };
}

export interface SyncRow {
  positionKey: string;
  oz: string;
  kurztext: string;
  status: SyncStatus;
  wort: string;
  /** Per field: where the AVA says something else. */
  felder: FieldState[];
  /** Fields changed since the last dispatch. */
  seitVersand: string[];
  /** For „übernommen“: the reasons the values carry („Rückimport 02_….X84 (X84 Angebot)“). */
  grund?: string;
  /** Further sentences, e.g. that the status also has a second side. */
  hinweise: string[];
}

export interface SyncState {
  zeilen: SyncRow[];
  /** Positions of the last dispatch that are gone from the LV. */
  entfallen: Change[];
  versand: ExchangeProcess | null;
  rueckmeldung: ExchangeProcess | null;
  zahlen: Record<SyncStatus, number>;
  /** „12 versandt, unverändert · 2 seit Versand geändert · 1 Konflikt“. */
  zusammenfassung: string;
}

/** Reasons of values taken from the AVA: the price return (0026) and the returned LV (0048). */
const REIMPORT = /^(Rückimport|aus AVA-Rücklauf)\s/;

/** AbweichungsFeld → the field names a three-way decision is recorded under. */
const FIELD_NAME: Record<DeviationField, string> = {
  EP: 'EP',
  Menge: 'Menge',
  Einheit: 'Einheit',
  Kurztext: 'Kurztext',
  Langtext: 'Langtext',
};

function money(n: number | null): string {
  return n === null ? '—' : `${n.toFixed(2).replace('.', ',')} €`;
}
function number(n: number | null): string {
  return n === null ? 'fehlt' : String(round2(n)).replace('.', ',');
}

/** What the AVA value collides with, if anything. */
function lockFor(p: Position, field: DeviationField): FieldState['sperre'] | undefined {
  if (field === 'EP') {
    if (p.manualPrice) {
      return { art: 'manuell', grund: p.manualPrice.reason, am: p.manualPrice.date };
    }
    if (p.priceConflict) {
      return {
        art: 'manuell',
        grund: `offener Preiskonflikt (${p.priceConflict.reason ?? 'Quelle anders'})`,
      };
    }
    // A generated position's price is the planner's entry in the price set (core `preisSperre`).
    if (!p.manual && p.module && p.unitPrice !== null) {
      return { art: 'berechnet', grund: 'Preis aus den Preisansätzen des Planers' };
    }
    return undefined;
  }
  if (field === 'Einheit') {
    return p.manual ? undefined : { art: 'berechnet', grund: 'Abrechnungseinheit des Planers' };
  }
  const f = field === 'Menge' ? 'quantity' : field === 'Kurztext' ? 'shortText' : 'longText';
  const o = p.overrides[f];
  if (o) return { art: 'manuell', grund: o.reason, am: o.date };
  if (!isUnlocked(p, f)) return { art: 'berechnet', grund: 'berechneter Wert, gesperrt' };
  return undefined;
}

/** Fields where the file and the LV differ now. */
function deviations(p: Position, w: ReturnValue): FieldState[] {
  const out: FieldState[] = [];
  const add = (field: DeviationField, lv: string, ava: string) => {
    const lock = lockFor(p, field);
    out.push({ feld: field, lv, ava, ...(lock ? { sperre: lock } : {}) });
  };
  if (w.ep !== null && (p.unitPrice === null || round2(p.unitPrice) !== round2(w.ep))) {
    add('EP', money(p.unitPrice), money(w.ep));
  }
  const quantityValue = quantityOrNull(p);
  if (w.menge !== null && (quantityValue === null || Math.abs(quantityValue - w.menge) >= 0.0005)) {
    add('Menge', number(quantityValue), number(w.menge));
  }
  if (w.einheit !== '' && w.einheit.trim() !== p.unit.trim()) {
    add('Einheit', p.unit || '—', w.einheit);
  }
  if (w.kurztext !== null && w.kurztext !== textHash(shortTextOf(p))) {
    add('Kurztext', shortTextOf(p), 'anders');
  }
  if (w.langtext !== null && w.langtext !== textHash(longTextOf(p))) {
    add('Langtext', 'wie im LV', 'anders');
  }
  return out;
}

/** The reasons of values this position took from a re-import. */
function reimportReasons(p: Position): string[] {
  const g = new Set<string>();
  for (const o of Object.values(p.overrides)) if (o && REIMPORT.test(o.reason)) g.add(o.reason);
  if (p.manualPrice && REIMPORT.test(p.manualPrice.reason)) g.add(p.manualPrice.reason);
  return [...g];
}

function emptyNumbers(): Record<SyncStatus, number> {
  return Object.fromEntries(SYNC_STATUS.map((s) => [s, 0])) as Record<SyncStatus, number>;
}

/**
 * The sync status of every live position of an LV. `gewerk` narrows the log to
 * the Gewerk of the open Spur (records without a Gewerk count for all).
 */
export function syncState(
  positions: readonly Position[],
  p: AvaProtocolData,
  trade?: string | null,
): SyncState {
  const matching = (v: ExchangeProcess) =>
    trade === undefined || trade === null || v.gewerk === null || v.gewerk === trade;
  const filtered: AvaProtocolData = { ...p, vorgaenge: processesFor(p).filter(matching) };
  const dispatch = lastDispatch(filtered);
  const returned = lastFeedback(filtered);

  const live = positions.filter((x) => !x.flags.isRemoved);
  const since = dispatch?.lvFassung ? changesAgainst(dispatch.lvFassung, positions) : null;
  const changedAfter = new Map(since?.geaendert.map((a) => [a.oz, a.felder as string[]]) ?? []);
  const newOz = new Set(since?.neu.map((a) => a.oz) ?? []);
  const dispatchedOz = new Set(dispatch?.lvFassung?.positionen.map((f) => f.oz) ?? []);

  const values = returned?.rueckmeldung?.werte ?? [];
  const keepFor = new Set(
    p.anwendungen
      .filter((a) => returned && a.importId === returned.id)
      .flatMap((a) => a.entscheidungen ?? [])
      .filter((e) => e.wahl === 'lvstudio' && e.positionKey)
      .map((e) => `${e.positionKey}|${e.feld}`),
  );
  const byKey = new Map(values.filter((w) => w.positionKey).map((w) => [w.positionKey, w]));
  const byOz = new Map(values.map((w) => [w.oz, w]));

  const lines: SyncRow[] = live
    .slice()
    .sort((a, b) => compareOz(a.oz, b.oz))
    .map((pos) => {
      const sinceDispatch = changedAfter.get(pos.oz) ?? (newOz.has(pos.oz) ? ['neu'] : []);
      const hints: string[] = [];
      let status: SyncStatus =
        !dispatch || !dispatchedOz.has(pos.oz)
          ? 'nur-lv-studio'
          : sinceDispatch.length > 0
            ? 'geaendert'
            : 'versandt';
      const w = byKey.get(pos.key) ?? byOz.get(pos.oz);
      const allFields = w ? deviations(pos, w) : [];
      // A field the planner decided „LV-Studio behalten“ on for this very file is no open deviation.
      const kept = allFields.filter((f) =>
        keepFor.has(`${pos.key}|${FIELD_NAME[f.feld]}`),
      );
      const fields = allFields.filter((f) => !kept.includes(f));
      if (kept.length > 0) {
        hints.push(
          `LV-Studio behalten (${kept.map((f) => f.feld).join(', ')}) — entschieden zu ${returned?.datei ?? 'der letzten Datei'}.`,
        );
      }
      const reasons = reimportReasons(pos);
      if (fields.some((f) => f.sperre)) status = 'konflikt';
      else if (fields.length > 0) status = 'abweichung';
      else if (reasons.length > 0) status = 'uebernommen';
      if (status !== 'geaendert' && sinceDispatch.length > 0 && dispatch) {
        hints.push(`Außerdem seit Versand geändert: ${sinceDispatch.join(', ')}.`);
      }
      if (w?.bieterkommentar)
        hints.push('Die Datei enthält einen Bieterkommentar zu dieser Position.');
      if (pos.priceConflict && status !== 'konflikt') {
        hints.push('Offener Preiskonflikt im LV.');
      }
      return {
        positionKey: pos.key,
        oz: pos.oz,
        kurztext: shortTextOf(pos),
        status,
        wort: SYNC_WORD[status].wort,
        felder: fields,
        seitVersand: sinceDispatch,
        ...(reasons.length > 0 ? { grund: reasons.join(' · ') } : {}),
        hinweise: hints,
      };
    });

  const numbers = emptyNumbers();
  for (const z of lines) numbers[z.status] += 1;
  const parts = SYNC_STATUS.filter((s) => numbers[s] > 0).map(
    (s) => `${numbers[s]} ${SYNC_WORD[s].wort}`,
  );
  if ((since?.entfallen.length ?? 0) > 0)
    parts.push(`${since?.entfallen.length} seit Versand entfallen`);
  return {
    zeilen: lines,
    entfallen: since?.entfallen ?? [],
    versand: dispatch,
    rueckmeldung: returned,
    zahlen: numbers,
    zusammenfassung: parts.length > 0 ? parts.join(' · ') : 'Keine Positionen.',
  };
}
