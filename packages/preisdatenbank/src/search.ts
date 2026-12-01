import type { PriceApproach } from '@lv-studio/kosten';
import {
  type Outlier,
  type OutlierRule,
  outliers,
  bandNotApplied,
  type PriceStatistics,
  priceStatistics,
  defaultOutlierRule,
} from '@lv-studio/rueckimport';
import { isCommissioned, sourceOf } from './stock.js';
import { indexSet, indexGone, type ProjectIndexChoice } from './index-chain.js';
import { normalUnit, isIdentifier, searchWords } from './text.js';
import type { PriceEntry, PriceDatabaseData, PriceSource } from './types.js';

/**
 * Search by logic (0051): words, codes, unit, filters — no AI needed.
 *
 * - Every word of the query must be found (as a word start — from four letters
 *   also inside a compound — in the short or long text, or through one of the
 *   office's synonyms). A word with a digit
 *   — T30, RC2, 12,5 — must match **exactly**: a prefix would let „T3" find
 *   „T30", and a door hit with the wrong fire rating looks right.
 * - Prices are compared only within one unit. A query over several units
 *   gets a statistic per unit, never one across them.
 * - The ranking is a reading aid (short-text hits before long-text hits), not
 *   a judgement; the statistic is over every hit, not over the top ones.
 */

export interface SearchQuery {
  text: string;
  /** Only this unit (spelling folded: m2 = m²). */
  einheit?: string | null;
  nurBeauftragt?: boolean;
  /** Price date from this year on, e.g. `2022`. */
  seitJahr?: number | null;
  gewerk?: string | null;
  projekt?: string | null;
  /** Price date for indexing; default the year of `jetzt`. */
  zielJahr?: number | null;
  /** The open project's part of the index chain (4d3); absent = no project. */
  projektIndex?: ProjectIndexChoice | null;
}

export interface PriceHit {
  eintrag: PriceEntry;
  quelle: PriceSource;
  beauftragt: boolean;
  /** 0…1, short-text matches weigh more. */
  passung: number;
  /** The price used in the statistic: indexed when the index covers both years, else the EP. */
  preis: number;
  /** „× 118,2 / 104,5 (Reihe ‚…‘ (eigene Einstellung · Standard), 2021 → 2026)" or why not. */
  indexWeg: string | null;
  ausreisser: Outlier | null;
}

export interface UnitGroup {
  einheit: string;
  treffer: PriceHit[];
  statistik: PriceStatistics | null;
  /** Statistic over the indexed prices (all hits had index values), or over the EPs as they were. */
  indexiert: boolean;
  bandHinweis: string | null;
  /** Statistic over the awarded prices only, where there are any. */
  beauftragt: PriceStatistics | null;
}

export interface SearchResult {
  anfrage: SearchQuery;
  gruppen: UnitGroup[];
  anzahl: number;
  /** Lines for the screen: what was not applied, why a filter found nothing. */
  hinweise: string[];
}

export interface SearchOptions {
  regel?: OutlierRule;
  jetzt: string;
}

function year(iso: string | null): number | null {
  if (!iso) return null;
  const m = /^(\d{4})/.exec(iso);
  return m ? Number(m[1]) : null;
}

/** Synonyms of one query word, folded; the word itself first. */
function variants(word: string, db: PriceDatabaseData): string[] {
  const out = [word];
  for (const group of db.synonyme) {
    const g = group.flatMap((s) => searchWords(s));
    if (g.includes(word)) for (const s of g) if (!out.includes(s)) out.push(s);
  }
  return out;
}

/**
 * A code matches exactly. A word matches as a word start, and from four
 * letters on also inside a word — German compounds: „Tür“ must find
 * „Innentür“ and „Ganzglastür“, „Wand“ the „Ständerwand“.
 */
function finds(query: string, words: readonly string[]): boolean {
  if (isIdentifier(query)) return words.includes(query);
  return words.some((w) => w.startsWith(query) || (query.length >= 4 && w.includes(query)));
}

export function search(db: PriceDatabaseData, query: SearchQuery, options: SearchOptions): SearchResult {
  const rule = options.regel ?? defaultOutlierRule();
  const target = query.zielJahr ?? year(options.jetzt) ?? new Date(options.jetzt).getFullYear();
  const words = searchWords(query.text);
  const hints: string[] = [];
  if (words.length === 0 && !query.einheit) {
    return { anfrage: query, gruppen: [], anzahl: 0, hinweise: ['Suchbegriff eingeben.'] };
  }
  const unit = query.einheit ? normalUnit(query.einheit) : null;
  const raw: { t: Omit<PriceHit, 'ausreisser'>; indexiert: boolean }[] = [];
  for (const e of db.eintraege) {
    const q = sourceOf(db, e);
    if (!q) continue;
    if (unit && normalUnit(e.einheit) !== unit) continue;
    if (query.gewerk && (q.gewerk ?? '') !== query.gewerk) continue;
    if (query.projekt && q.projekt !== query.projekt) continue;
    const j = year(q.preisstand);
    if (query.seitJahr && (j === null || j < query.seitJahr)) continue;
    const commissioned = isCommissioned(db, e);
    if (query.nurBeauftragt && !commissioned) continue;
    const short = searchWords(e.kurztext);
    const long = searchWords(e.langtext ?? '');
    let items = 0;
    let all = true;
    for (const w of words) {
      const v = variants(w, db);
      if (v.some((x) => finds(x, short))) items += 1;
      else if (v.some((x) => finds(x, long))) items += 0.5;
      else {
        all = false;
        break;
      }
    }
    if (!all) continue;
    const ix = indexGone(db, e.ep, q.preisstand, target, { gewerk: q.gewerk, projekt: query.projektIndex ?? null });
    raw.push({
      t: {
        eintrag: e,
        quelle: q,
        beauftragt: commissioned,
        passung: words.length === 0 ? 1 : items / words.length,
        preis: ix.preis,
        indexWeg: ix.text,
      },
      indexiert: ix.indexiert,
    });
  }

  const toUnit = new Map<string, typeof raw>();
  for (const r of raw) {
    const k = normalUnit(r.t.eintrag.einheit);
    toUnit.set(k, [...(toUnit.get(k) ?? []), r]);
  }
  const groups: UnitGroup[] = [...toUnit.values()]
    .map((list) => {
      // Indexed only when every hit is: a statistic over half-indexed prices mixes two price dates.
      const indexed = list.length > 0 && list.every((r) => r.indexiert);
      const price = (r: (typeof list)[number]) => (indexed ? r.t.preis : r.t.eintrag.ep);
      const stat = priceStatistics(list.map(price));
      const statCommissioned = priceStatistics(list.filter((r) => r.t.beauftragt).map(price));
      const hits: PriceHit[] = list
        .map((r) => ({
          ...r.t,
          preis: price(r),
          ausreisser: outliers(price(r), stat, rule),
        }))
        .sort(
          (a, b) =>
            b.passung - a.passung ||
            Number(b.beauftragt) - Number(a.beauftragt) ||
            (b.quelle.preisstand ?? '').localeCompare(a.quelle.preisstand ?? ''),
        );
      return {
        einheit: list[0]?.t.eintrag.einheit ?? '',
        treffer: hits,
        statistik: stat,
        indexiert: indexed,
        bandHinweis: bandNotApplied(stat, rule),
        beauftragt: statCommissioned,
      };
    })
    .sort((a, b) => b.treffer.length - a.treffer.length);

  if (groups.length > 1) {
    hints.push(
      `Treffer in ${groups.length} Einheiten (${groups.map((g) => g.einheit).join(', ')}) — je Einheit eine Statistik, nie über Einheiten hinweg.`,
    );
  }
  const isSet = indexSet(db.indizes, query.projektIndex);
  if (isSet && groups.some((g) => !g.indexiert)) {
    hints.push('Preisindex: nicht für alle Treffer Werte — dort Preise wie angeboten.');
  }
  if (db.indizes.reihen.length === 0) {
    hints.push('Kein Preisindex eingetragen — Preise wie angeboten, mit ihrem Preisstand.');
  } else if (!isSet) {
    hints.push('Keine Indexreihe gewählt (weder Standard noch Gewerk) — Preise wie angeboten, mit ihrem Preisstand.');
  }
  if (raw.length === 0 && db.eintraege.length > 0) {
    const filter = [
      unit ? `Einheit ${query.einheit}` : '',
      query.nurBeauftragt ? 'nur beauftragt' : '',
      query.seitJahr ? `ab ${query.seitJahr}` : '',
      query.gewerk ? `Gewerk ${query.gewerk}` : '',
    ].filter(Boolean);
    hints.push(`Nichts gefunden${filter.length > 0 ? ` mit ${filter.join(', ')}` : ''}.`);
  }
  return { anfrage: query, gruppen: groups, anzahl: raw.length, hinweise: hints };
}

/**
 * The database as price candidates for the Schätzpreise block. No OZ: an OZ
 * from another project says nothing about this one, and `schaetzpreise()`
 * would prefer it over the text. The source names project, bidder and award.
 */
export function asPriceApproaches(
  db: PriceDatabaseData,
  filter: {
    nurBeauftragt?: boolean;
    /** Only prices dated from this year on; an undated price is left out then (its age is unknown). */
    seitJahr?: number | null;
    /** Index every price to this year through the index chain, where its series covers both dates. */
    zielJahr?: number | null;
    /** The open project's part of the index chain (4d3). */
    projektIndex?: ProjectIndexChoice | null;
  } = {},
): PriceApproach[] {
  return db.eintraege.flatMap((e) => {
    const q = sourceOf(db, e);
    if (!q) return [];
    const commissioned = isCommissioned(db, e);
    if (filter.nurBeauftragt && !commissioned) return [];
    const from = year(q.preisstand);
    if (filter.seitJahr != null && (from === null || from < filter.seitJahr)) return [];
    const ix = filter.zielJahr != null && e.ep !== null ? indexGone(db, e.ep, q.preisstand, filter.zielJahr, { gewerk: q.gewerk, projekt: filter.projektIndex ?? null }) : null;
    const group = `Preisdatenbank · ${q.projekt}${q.gewerk ? ` · ${q.gewerk}` : ''} · ${e.bieter}${commissioned ? ' (beauftragt)' : ''}`;
    return [
      {
        oz: null,
        kurztext: e.kurztext,
        einheit: e.einheit,
        ep: ix ? ix.preis : e.ep,
        quelle: `${group}${ix?.text ? ` · ${ix.text}` : ''}`,
        datum: q.preisstand,
        // One column per project and bidder in the Preisauffächerung; the index path travels beside it.
        gruppe: group,
        epQuelle: e.ep,
        index: ix?.text ?? null,
      },
    ];
  });
}

/** Counts for the header: sources, prices, projects, awards. */
export function stockNumbers(db: PriceDatabaseData): {
  quellen: number;
  preise: number;
  projekte: number;
  beauftragt: number;
} {
  return {
    quellen: db.quellen.length,
    preise: db.eintraege.length,
    projekte: new Set(db.quellen.map((q) => q.projekt)).size,
    beauftragt: db.eintraege.filter((e) => isCommissioned(db, e)).length,
  };
}
