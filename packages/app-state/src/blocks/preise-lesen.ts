import { priceBasisFromFile } from '@lv-studio/kosten';
import { readPriceDatabase, sourceOf } from '@lv-studio/preisdatenbank';
import { bidderNameOf, readAvaFile } from '@lv-studio/rueckimport';
import { type Bundle, PLUG_ROLE_WHERE, valuesOf } from '@lv-studio/workflow';
import { lvsByRole, unusedLvs } from '../offers.js';
import { pricedLvOut } from '../price-fill.js';
import { asText, configText, heldFile } from '../runner-helpers.js';
import type { PricesReadPayload } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

/**
 * NE14: the offers on the wire, by the Rolle of their plug at IN. Each offer (Rolle Angebot) is read through
 * the AVA-Rückimport's reader and goes out as its own prices, with its file and its bidder (the planner's
 * name for the file, `config.bieter`, else the name in the X84, else none); the tendered LV (Rolle
 * Ausschreibung) goes on unchanged — an offer's price is never the tendered LV's. A file without a Rolle is
 * named, never read. Null when no offer came: the block then works as before (a plug without a Rolle behaves
 * as before), reading the price list it holds into the LV on the wire.
 */
function offersOnWire(block: string, config: Record<string, unknown>, inputs: Bundle): Bundle | null {
  const sorted = lvsByRole(valuesOf(inputs, 'lv'));
  if (sorted.offers.length === 0) return null;
  const unused = unusedLvs(sorted);
  const names = (config.bieter ?? {}) as Record<string, unknown>;
  const prices = sorted.offers.map((offer, i): PricesReadPayload => {
    const text = asText(offer.file);
    const read = readAvaFile(text, offer.datei);
    if (!read.ok) throw new Error(`${offer.datei}: ${read.fehler}`);
    const own = names[offer.datei];
    const bidder = (typeof own === 'string' && own.trim() !== '' ? own.trim() : null) ?? bidderNameOf(text);
    const rows = read.datei.positionen.filter((p) => !p.doppelt);
    const without = rows.filter((p) => p.ep === null).length;
    return {
      kind: 'preise-gelesen',
      block,
      datei: offer.datei,
      art: 'angebot',
      plugRole: 'angebot',
      file: offer.file,
      preise: rows.map((p) => ({ oz: p.oz, kurztext: p.kurztext, einheit: p.einheit || null, ep: p.ep, bieter: bidder })),
      bericht: [
        `${rows.length} Positionen aus ${offer.datei} (X${read.datei.phase})${bidder ? `, Bieter ${bidder}` : ', Bieter nicht genannt'}.`,
        ...(without > 0 ? [`${without} Position(en) ohne Preis: sie bleiben leer.`] : []),
        read.datei.hinweis,
        ...read.bericht.map((m) => m.text),
        ...(i === 0 ? unused : []),
        ...(i === 0 && sorted.tendered.length > 0 ? ['Das ausgeschriebene LV geht unverändert weiter; die Preise der Angebote gehen als Preise weiter.'] : []),
      ],
    };
  });
  return { prices, ...(sorted.tendered.length > 0 ? { lv: sorted.tendered } : {}) };
}

export const preiseLesenBehaviour = defineBehaviour('preise-lesen', {
  wireFrom: ['lv'],
  /**
   * „Preise lesen“: an offer (X84; also X82/X86, which carry prices) through the AVA-Rückimport's
   * reader, or the office's price database file through its own reader. Writes nothing into the
   * Preisdatenbank — that is „In Preisdatenbank übernehmen“, on a click.
   */
  runner: (context) => async ({ instance, inputs }) => {
    // NE14: offers at IN by their Rolle come first; without them the block reads the file it holds.
    const byRole = offersOnWire(instance.id, instance.config, inputs);
    if (byRole) return byRole;
    const file = heldFile(context, instance.id, instance.config, /./, 'Dateien');
    if (!file) {
      const unused = unusedLvs(lvsByRole(valuesOf(inputs, 'lv')));
      throw new Error(
        `Keine Preise: weder ein Angebot am Eingang (an IN laden, Verwendung Angebot) noch eine Preisliste im Baustein.${unused.length > 0 ? ` ${unused.join(' ')}` : ` ${PLUG_ROLE_WHERE}`}`,
      );
    }
    if (/.(xlsx|xlsm|csv)$/i.test(file.name)) {
      // A price list: rows of Kurztext, Einheit, EP through the reader of the Schätzpreise.
      const bytes = typeof file.inhalt === 'string' ? new TextEncoder().encode(file.inhalt) : file.inhalt;
      const r = await priceBasisFromFile(bytes, file.name);
      if (!r.ok) throw new Error(`${file.name}: ${r.fehler}`);
      const rows = r.ergebnis.ansaetze;
      const without = rows.filter((x) => x.ep === null).length;
      const payload: PricesReadPayload = {
        kind: 'preise-gelesen',
        block: instance.id,
        datei: file.name,
        art: 'preisliste',
        preise: rows.map((x) => ({ oz: x.oz ?? '', kurztext: x.kurztext, einheit: x.einheit, ep: x.ep, bieter: null })),
        bericht: [
          `${rows.length} Preise aus der Preisliste ${file.name}.`,
          ...(without > 0 ? [`${without} Zeile(n) ohne Preis.`] : []),
          ...r.ergebnis.bericht.map((m) => m.text),
        ],
      };
      return pricedLvOut(inputs, payload);
    }
    const text = asText(file);
    if (text.trimStart().startsWith('{')) {
      const r = readPriceDatabase(text);
      if (!r.ok) throw new Error(`${file.name}: ${r.fehler}.`);
      const payload: PricesReadPayload = {
        kind: 'preise-gelesen',
        block: instance.id,
        datei: file.name,
        art: 'preisdatenbank',
        preise: r.db.eintraege.map((e) => ({ oz: e.oz, kurztext: e.kurztext, einheit: e.einheit, ep: e.ep, bieter: e.bieter || null })),
        bericht: [
          `${r.db.eintraege.length} Preise aus ${r.db.quellen.length} Quelle(n) der Preisdatenbank ${file.name}.`,
          ...(r.verworfen > 0 ? [`${r.verworfen} Eintrag/Einträge passten nicht und wurden nicht gelesen.`] : []),
          ...[...new Set(r.db.eintraege.map((e) => sourceOf(r.db, e)?.preisstand ?? null))].includes(null)
            ? ['Preise ohne Preisstand: sie werden nicht indexiert.']
            : [],
        ],
      };
      return pricedLvOut(inputs, payload);
    }
    const read = readAvaFile(text, file.name);
    if (!read.ok) throw new Error(`${file.name}: ${read.fehler}`);
    const bidder = configText(instance.config, 'bieter') ?? file.rolle ?? bidderNameOf(text);
    const rows = read.datei.positionen.filter((p) => !p.doppelt);
    const without = rows.filter((p) => p.ep === null).length;
    const payload: PricesReadPayload = {
      kind: 'preise-gelesen',
      block: instance.id,
      datei: file.name,
      art: 'angebot',
      preise: rows.map((p) => ({ oz: p.oz, kurztext: p.kurztext, einheit: p.einheit || null, ep: p.ep, bieter: bidder })),
      bericht: [
        `${rows.length} Positionen aus ${file.name} (X${read.datei.phase})${bidder ? `, Bieter ${bidder}` : ', Bieter nicht genannt'}.`,
        ...(without > 0 ? [`${without} Position(en) ohne Preis.`] : []),
        read.datei.hinweis,
        ...read.bericht.map((m) => m.text),
      ],
    };
    return pricedLvOut(inputs, payload);
  },
});
