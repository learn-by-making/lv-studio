import { priceBasisFromFile } from '@lv-studio/kosten';
import { readPriceDatabase, sourceOf } from '@lv-studio/preisdatenbank';
import { bidderNameOf, readAvaFile } from '@lv-studio/rueckimport';
import { pricedLvOut } from '../price-fill.js';
import { asText, configText, heldFile } from '../runner-helpers.js';
import type { PricesReadPayload } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

export const preiseLesenBehaviour = defineBehaviour('preise-lesen', {
  wireFrom: ['lv'],
  /**
   * „Preise lesen“: an offer (X84; also X82/X86, which carry prices) through the AVA-Rückimport's
   * reader, or the office's price database file through its own reader. Writes nothing into the
   * Preisdatenbank — that is „In Preisdatenbank übernehmen“, on a click.
   */
  runner: (context) => async ({ instance, inputs }) => {
    const file = heldFile(context, instance.id, instance.config, /./, 'Dateien');
    if (!file) throw new Error('Keine Preisdatei im Baustein geladen (X84 oder Preisdatenbank).');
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
