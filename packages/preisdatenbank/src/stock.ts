import { readIndexSettings } from './index-chain.js';
import {
  type Ingest,
  emptyPriceDatabase,
  PRICE_DATABASE_FORMAT,
  PRICE_DATABASE_FORMAT_1,
  type PriceEntry,
  type PriceDatabaseData,
  type PriceSource,
  type Surcharge,
} from './types.js';

/**
 * Keeping the database (0051). Unlike the project log this is a reference
 * collection, so a source can be taken out again — whole, by its checksum,
 * never one price quietly: a price list with single prices removed is a
 * selection nobody can see.
 */

export interface PriceResult {
  db: PriceDatabaseData;
  /** One sentence for the toast or the log. */
  text: string;
  neu: number;
}

const DATE = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.');

export function sameAward(a: { projekt: string; gewerk: string | null }, b: { projekt: string; gewerk: string | null }): boolean {
  return a.projekt === b.projekt && (a.gewerk ?? '') === (b.gewerk ?? '');
}

/** The same file twice is one source: the second time adds nothing and says so. */
export function add(db: PriceDatabaseData, a: Ingest): PriceResult {
  const there = db.quellen.find((q) => q.id === a.quelle.id);
  if (there) {
    return {
      db,
      neu: 0,
      text: `${a.quelle.datei}: schon in der Preisdatenbank (aufgenommen am ${DATE(there.aufgenommen)} aus ${there.projekt}).`,
    };
  }
  let surcharges = db.zuschlaege;
  let surchargeText = '';
  if (a.zuschlag) {
    const z = a.zuschlag;
    const old = db.zuschlaege.find((x) => sameAward(x, z));
    if (!old) {
      surcharges = [...db.zuschlaege, z];
      surchargeText = ` · Zuschlag ${z.bieter}`;
    } else if (old.bieter !== z.bieter) {
      surchargeText = ` · Zuschlag bleibt ${old.bieter} (die Datei nennt ${z.bieter} — bitte prüfen)`;
    }
  }
  const omitted = a.ausgelassen.length > 0 ? `, ${a.ausgelassen.length} ausgelassen` : '';
  return {
    db: {
      ...db,
      quellen: [...db.quellen, { ...a.quelle, bericht: [...a.quelle.bericht, ...a.ausgelassen] }],
      eintraege: [...db.eintraege, ...a.eintraege],
      zuschlaege: surcharges,
    },
    neu: a.eintraege.length,
    text: `${a.quelle.datei}: ${a.eintraege.length} Preis(e) aufgenommen${omitted}${surchargeText}.`,
  };
}

export function removeSource(db: PriceDatabaseData, id: string): PriceResult {
  const q = db.quellen.find((x) => x.id === id);
  if (!q) return { db, neu: 0, text: 'Quelle nicht in der Preisdatenbank.' };
  const gone = db.eintraege.filter((e) => e.quelle === id).length;
  return {
    db: {
      ...db,
      quellen: db.quellen.filter((x) => x.id !== id),
      eintraege: db.eintraege.filter((e) => e.quelle !== id),
    },
    neu: 0,
    text: `${q.datei} entfernt (${gone} Preis(e)).`,
  };
}

/**
 * The planner corrects what a source is about: its price date (unknown for a
 * file whose name carries none), project or Gewerk. The prices stay as read.
 */
export function changeSource(
  db: PriceDatabaseData,
  id: string,
  details: Partial<Pick<PriceSource, 'preisstand' | 'projekt' | 'gewerk'>>,
): PriceResult {
  const q = db.quellen.find((x) => x.id === id);
  if (!q) return { db, neu: 0, text: 'Quelle nicht in der Preisdatenbank.' };
  if (details.preisstand !== undefined && details.preisstand !== null && !/^\d{4}(-\d{2}-\d{2}|-Q[1-4])?$/.test(details.preisstand)) {
    return { db, neu: 0, text: `Preisstand „${details.preisstand}“ ist kein Datum (JJJJ-MM-TT), kein Quartal (JJJJ-Qn) und kein Jahr.` };
  }
  return {
    db: { ...db, quellen: db.quellen.map((x) => (x.id === id ? { ...x, ...details } : x)) },
    neu: 0,
    text: `${q.datei}: Angaben geändert.`,
  };
}

/** The planner's award for one Vergabe; `null` takes it back. Overrides one from an X86, and says so. */
export function setSurcharge(
  db: PriceDatabaseData,
  award: { projekt: string; gewerk: string | null },
  bidder: string | null,
  now: string,
): PriceResult {
  const without = db.zuschlaege.filter((z) => !sameAward(z, award));
  const old = db.zuschlaege.find((z) => sameAward(z, award));
  const where = `${award.projekt}${award.gewerk ? ` · ${award.gewerk}` : ''}`;
  if (bidder === null) {
    return { db: { ...db, zuschlaege: without }, neu: 0, text: `Zuschlag ${where} zurückgenommen.` };
  }
  const z: Surcharge = { ...award, bieter: bidder, datum: now.slice(0, 10), herkunft: 'planer' };
  const before = old && old.bieter !== bidder ? ` (vorher ${old.bieter}${old.herkunft === 'x86' ? ', aus X86' : ''})` : '';
  return { db: { ...db, zuschlaege: [...without, z] }, neu: 0, text: `Zuschlag ${where}: ${bidder}${before}.` };
}

export function sourceOf(db: PriceDatabaseData, e: PriceEntry): PriceSource | undefined {
  return db.quellen.find((q) => q.id === e.quelle);
}

/** Whether a price is the one that got the order: an X86, or the bidder of the Vergabe's award. */
export function isCommissioned(db: PriceDatabaseData, e: PriceEntry): boolean {
  const q = sourceOf(db, e);
  if (!q) return false;
  if (q.art === 'x86') return true;
  return db.zuschlaege.some((z) => sameAward(z, q) && z.bieter === e.bieter);
}

/**
 * The team file into one's own: sources by checksum (a known one is skipped),
 * an award only where one has none — two awards that differ are reported,
 * the own one stays. Synonyms and the index are the receiver's: confirmation
 * does not travel (as for rule sets).
 */
export function merge(db: PriceDatabaseData, others: PriceDatabaseData): PriceResult & { konflikte: string[] } {
  const known = new Set(db.quellen.map((q) => q.id));
  const newSources = others.quellen.filter((q) => !known.has(q.id));
  const newIds = new Set(newSources.map((q) => q.id));
  const newEntries = others.eintraege.filter((e) => newIds.has(e.quelle));
  const conflicts: string[] = [];
  const surcharges = [...db.zuschlaege];
  for (const z of others.zuschlaege) {
    const own = surcharges.find((x) => sameAward(x, z));
    if (!own) surcharges.push(z);
    else if (own.bieter !== z.bieter)
      conflicts.push(`${z.projekt}${z.gewerk ? ` · ${z.gewerk}` : ''}: hier ${own.bieter}, in der Datei ${z.bieter} — eigener bleibt`);
  }
  return {
    db: {
      ...db,
      quellen: [...db.quellen, ...newSources],
      eintraege: [...db.eintraege, ...newEntries],
      zuschlaege: surcharges,
    },
    neu: newEntries.length,
    konflikte: conflicts,
    text: `${newSources.length} Quelle(n) mit ${newEntries.length} Preis(en) übernommen, ${others.quellen.length - newSources.length} schon vorhanden${conflicts.length > 0 ? `, ${conflicts.length} Zuschlag-Konflikt(e)` : ''}.`,
  };
}

/* ---------- file ---------- */

export function priceDatabaseText(db: PriceDatabaseData): string {
  return `${JSON.stringify(db, null, 1)}\n`;
}

const isText = (x: unknown): x is string => typeof x === 'string';
const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * Reads a `lvstudio-preisdatenbank/2` file, or a `/1` file (its one index series becomes the only
 * series and the Standard, 4d3). Rows that do not fit are counted, never repaired.
 */
export function readPriceDatabase(
  text: string,
): { ok: true; db: PriceDatabaseData; verworfen: number } | { ok: false; fehler: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, fehler: 'keine Preisdatenbank-Datei (kein JSON)' };
  }
  const o = raw as (Partial<Omit<PriceDatabaseData, 'format'>> & { format?: string; index?: unknown }) | null;
  if (!o || (o.format !== PRICE_DATABASE_FORMAT && o.format !== PRICE_DATABASE_FORMAT_1)) {
    return { ok: false, fehler: `kein ${PRICE_DATABASE_FORMAT}` };
  }
  let discarded = 0;
  const sources = (Array.isArray(o.quellen) ? o.quellen : []).filter((q) => {
    const ok = q && isText(q.id) && isText(q.datei) && isText(q.projekt) && isText(q.art);
    if (!ok) discarded += 1;
    return ok;
  });
  const ids = new Set(sources.map((q) => q.id));
  const entries = (Array.isArray(o.eintraege) ? o.eintraege : []).filter((e) => {
    const ok =
      e && isText(e.id) && ids.has(e.quelle) && isText(e.kurztext) && isText(e.einheit) && e.einheit.trim() !== '' && isNumber(e.ep);
    if (!ok) discarded += 1;
    return ok;
  });
  const empty = emptyPriceDatabase();
  return {
    ok: true,
    verworfen: discarded,
    db: {
      ...empty,
      quellen: sources,
      eintraege: entries,
      zuschlaege: Array.isArray(o.zuschlaege) ? o.zuschlaege.filter((z) => z && isText(z.projekt) && isText(z.bieter)) : [],
      synonyme: Array.isArray(o.synonyme) ? o.synonyme.filter((g) => Array.isArray(g) && g.every(isText)) : [],
      indizes: readIndexSettings(o),
    },
  };
}
