/**
 * The block „In Preisdatenbank übernehmen": the prices of a Preisspiegel into the own database.
 *
 * Input is what the Preisspiegel hands on (PRS, port `prices`): bidders and per OZ the EP of each.
 * Every price goes in with its bidder, its offer date and its Vergabe (project, lot, Gewerk; per
 * price OZ, short text, unit) — **as offered, not indexed**: indexing happens when a price is read
 * (`indexWeg`), so a series entered later still makes it right. A discount on the whole offer is not
 * worked into the EP and is said.
 *
 * Nothing here writes by itself: `preisspiegelVorschau` says what would go in, `preisspiegelUebernehmen`
 * does it — the app calls it only on the planner's click. The same Vergabe and bidder twice is one
 * source: the second time adds nothing and says where the first came from, also when that was an
 * offer file read in elsewhere.
 */
import { ozIndex } from '@lv-studio/rueckimport';
import type { LvRow } from './ingest.js';
import { add } from './stock.js';
import type { Ingest, PriceEntry, PriceDatabaseData, PriceSource } from './types.js';

/** The part of a Preisspiegel this block reads (structural: what the PRS wire carries). */
export interface MirrorPrices {
  bieter: readonly string[];
  zeilen: readonly { oz: string; kurztext: string; einheit: string; menge: number | null; eps: readonly (number | null)[] }[];
  /** A discount per bidder, where stated; not worked into an EP. */
  nachlaesse?: readonly (unknown | null)[];
}

/** Which award procedure the prices belong to. */
export interface AwardInfo {
  projekt: string;
  /** Lot, where the planner named one; `null` = not stated. */
  los: string | null;
  gewerk: string | null;
}

export interface AdoptionInput {
  vergabe: AwardInfo;
  /** Offer date per bidder, `JJJJ-MM-TT`; a missing one is asked for, never guessed. */
  angebotsdatum: Readonly<Record<string, string | null | undefined>>;
  /** ISO, from the app's clock. */
  jetzt: string;
  /** The LV's long texts by OZ, where the Preisspiegel has only the short text. */
  lv?: readonly LvRow[];
}

const fold = (t: string | null) => (t ?? '').trim().toLocaleLowerCase('de-DE');

/** The key of one bidder in one Vergabe: the same pair is the same source. */
export function bidComparisonSourceId(v: AwardInfo, bidder: string): string {
  return ['preisspiegel', fold(v.projekt), fold(v.los), fold(v.gewerk), fold(bidder)].join('|');
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** One Aufnahme per bidder: what would go into the database. Nothing is written. */
export function fromBidComparison(mirror: MirrorPrices, e: AdoptionInput): Ingest[] {
  const index = ozIndex(e.lv ?? [], (z) => z.oz);
  const awardText = [e.vergabe.projekt, e.vergabe.los ? `Los ${e.vergabe.los}` : null, e.vergabe.gewerk].filter(Boolean).join(' · ');
  return mirror.bieter.map((bidder, b) => {
    const id = bidComparisonSourceId(e.vergabe, bidder);
    const date = e.angebotsdatum[bidder]?.trim() || null;
    const priceLevel = date && DATE.test(date) ? date : null;
    const report: string[] = [`Preisspiegel ${awardText}, Bieter ${bidder}`];
    if (date && !priceLevel) report.push(`Angebotsdatum „${date}“ ist kein Datum (JJJJ-MM-TT) — als unbekannt aufgenommen`);
    if (!priceLevel) report.push('Angebotsdatum fehlt — nicht indexierbar, bis es in der Preisdatenbank nachgetragen ist');
    if (mirror.nachlaesse?.[b]) report.push('Nachlass des Angebots nicht eingerechnet — die EP stehen wie angeboten');
    const omitted: string[] = [];
    const entries: PriceEntry[] = [];
    for (const z of mirror.zeilen) {
      const unitPriceValue = z.eps[b] ?? null;
      if (unitPriceValue === null) {
        omitted.push(`${bidder} ${z.oz}: kein Einheitspreis`);
        continue;
      }
      if (!z.einheit.trim()) {
        omitted.push(`${bidder} ${z.oz}: keine Einheit — ein Preis ohne Einheit vergleicht mit nichts`);
        continue;
      }
      entries.push({
        id: `${id}#${z.oz}`,
        quelle: id,
        bieter: bidder,
        oz: z.oz,
        kurztext: z.kurztext,
        langtext: index.finde(z.oz).treffer?.langtext ?? null,
        einheit: z.einheit.trim(),
        menge: z.menge,
        ep: unitPriceValue,
      });
    }
    const source: PriceSource = {
      id,
      art: 'preisspiegel',
      datei: `Preisspiegel ${awardText} · ${bidder}`,
      projekt: e.vergabe.projekt,
      gewerk: e.vergabe.gewerk,
      los: e.vergabe.los,
      preisstand: priceLevel,
      aufgenommen: e.jetzt,
      bieter: [bidder],
      bericht: report,
    };
    return { quelle: source, eintraege: entries, ausgelassen: omitted };
  });
}

const DE = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.');

/**
 * Is this bidder of this Vergabe already in the database — by this block, or from an offer file of
 * the same project, Gewerk and bidder? Then the sentence that says where from; else `null`.
 */
export function alreadyAdopted(db: PriceDatabaseData, a: Ingest): string | null {
  const q = a.quelle;
  const there =
    db.quellen.find((x) => x.id === q.id) ??
    db.quellen.find(
      (x) =>
        x.art !== 'preisspiegel' &&
        fold(x.projekt) === fold(q.projekt) &&
        fold(x.gewerk) === fold(q.gewerk) &&
        x.bieter.some((b) => fold(b) === fold(q.bieter[0] ?? '')),
    );
  if (!there) return null;
  const how = there.id === q.id ? 'mit diesem Baustein' : `aus ${there.datei}`;
  return `${q.bieter[0]}: schon in der Preisdatenbank (${how}, aufgenommen am ${DE(there.aufgenommen)}) — nicht doppelt übernommen`;
}

export interface AdoptionPreview {
  aufnahmen: Ingest[];
  /** Per bidder already in: the sentence; these are skipped on „Übernehmen". */
  doppelt: Record<string, string>;
  preise: number;
  ohneDatum: string[];
}

export function bidComparisonPreview(db: PriceDatabaseData, intakes: readonly Ingest[]): AdoptionPreview {
  const duplicate: Record<string, string> = {};
  for (const a of intakes) {
    const s = alreadyAdopted(db, a);
    if (s) duplicate[a.quelle.bieter[0] ?? a.quelle.id] = s;
  }
  const fresh = intakes.filter((a) => !duplicate[a.quelle.bieter[0] ?? a.quelle.id]);
  return {
    aufnahmen: [...intakes],
    doppelt: duplicate,
    preise: fresh.reduce((n, a) => n + a.eintraege.length, 0),
    ohneDatum: fresh.filter((a) => a.quelle.preisstand === null).map((a) => a.quelle.bieter[0] ?? ''),
  };
}

export interface Adoption {
  db: PriceDatabaseData;
  neu: number;
  /** One line per bidder: taken over, or why not — for the toast and the project log. */
  zeilen: string[];
}

/** The click: every bidder not already in goes in; the others are reported, never doubled. */
export function adoptBidComparison(db: PriceDatabaseData, intakes: readonly Ingest[]): Adoption {
  let current = db;
  let fresh = 0;
  const lines: string[] = [];
  for (const a of intakes) {
    const duplicate = alreadyAdopted(current, a);
    if (duplicate) {
      lines.push(duplicate);
      continue;
    }
    const r = add(current, a);
    current = r.db;
    fresh += r.neu;
    const date = a.quelle.preisstand ? `Angebot vom ${DE(a.quelle.preisstand)}` : 'Angebotsdatum fehlt';
    const from = a.ausgelassen.length > 0 ? `, ${a.ausgelassen.length} ohne Preis oder Einheit ausgelassen` : '';
    lines.push(`${a.quelle.bieter[0]}: ${r.neu} Preis(e) übernommen (${date}, nicht indexiert${from})`);
  }
  return { db: current, neu: fresh, zeilen: lines };
}
