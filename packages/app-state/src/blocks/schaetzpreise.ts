import { importGaeb } from '@lv-studio/gaeb';
import {
  type PriceApproach,
  priceBasisFromLv,
  priceBasisFromFile,
  estimatedPrices,
  priceFan,
} from '@lv-studio/kosten';
import { asPriceApproaches, indexSet, indexGone } from '@lv-studio/preisdatenbank';
import type { Message } from '@lv-studio/wandler';
import { pricedLvOut } from '../price-fill.js';
import {
  lvFrom,
  heldFilesOf,
  priceFilter,
  projectIndex,
  textOf,
  bytesOf,
  configNumberOrNull,
  costsLv,
} from '../module-results-run.js';
import type { EstimatedPricesPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const schaetzpreiseBehaviour = defineBehaviour('schaetzpreise', {
  wireFrom: ['lv'],
  step: 'schaetzpreise',
  /** Proposals only: applying one is `schaetzpreiseUebernehmen` in the store, as a manual EP. */
  runner: (context) => async ({ instance, inputs }) => {
    const { titles, positions } = lvFrom(inputs, context);
    if (positions.length === 0) throw new Error('Kein LV angekommen.');
    const files = heldFilesOf(context, instance.id);
    // The office's Preisdatenbank is a price basis too, unless the block says no.
    const db =
      instance.config.preisdatenbank === false ? null : context.state?.().priceDatabase;
    const fromDb = db
      ? asPriceApproaches(db, { nurBeauftragt: instance.config.nurBeauftragt === true, ...priceFilter(instance.config), projektIndex: projectIndex(context) })
      : [];
    if (files.length === 0 && fromDb.length === 0) {
      throw new Error(
        'Keine Preisbasis: weder eine Datei im Baustein noch Preise in der Preisdatenbank.',
      );
    }
    const rates: PriceApproach[] = [...fromDb];
    const report: Message[] = [];
    if (fromDb.length > 0) {
      report.push({
        art: 'info',
        text: `Preisdatenbank: ${fromDb.length} Preis(e)${instance.config.nurBeauftragt === true ? ' (nur beauftragte)' : ''} als Preisbasis.`,
      });
    }
    for (const d of files) {
      if (/\.x8\d$/i.test(d.name)) {
        const base = priceBasisFromLv(
          importGaeb(textOf(d), d.name),
          d.name.replace(/\.[^.]+$/, ''),
          null,
        );
        rates.push(...base.ansaetze);
        report.push(...base.bericht);
      } else {
        const r = await priceBasisFromFile(bytesOf(d), d.name);
        if (!r.ok) {
          report.push({ art: 'verworfen', text: `${d.name}: ${r.fehler}` });
          continue;
        }
        rates.push(...r.ergebnis.ansaetze);
        report.push(...r.ergebnis.bericht);
      }
    }
    // The index chain also for the files loaded here, where their date is known;
    // their Gewerk is the open Spur's.
    const { zielJahr: targetYear } = priceFilter(instance.config);
    const pIndex = projectIndex(context);
    const withIndex = db != null && targetYear !== null && indexSet(db.indizes, pIndex);
    if (db && withIndex && targetYear !== null) {
      let indexed = 0;
      for (let i = fromDb.length; i < rates.length; i += 1) {
        const a = rates[i] as PriceApproach;
        if (a.ep === null) continue;
        const ix = indexGone(db, a.ep, a.datum, targetYear, { gewerk: context.trade ?? null, projekt: pIndex });
        if (ix.indexiert) indexed += 1;
        rates[i] = { ...a, ep: ix.preis, epQuelle: a.ep, index: ix.text, gruppe: a.gruppe ?? a.quelle };
      }
      report.push({ art: 'info', text: `${indexed} Preis(e) aus den Dateien des Bausteins auf ${targetYear} indexiert (Indexkette).` });
    } else if (targetYear !== null) {
      report.push({ art: 'info', text: 'Kein Preisindex gewählt (Werkzeug Preisdatenbank) — Preise wie angeboten.' });
    }
    const factor = configNumberOrNull(instance.config, 'indexFaktor');
    if (factor != null && withIndex) {
      report.push({ art: 'unklar', text: 'Index und Indexfaktor sind beide gesetzt — die Preise sind zweimal angepasst. Eines davon ausschalten.' });
    }
    const lv = costsLv(positions, titles, context);
    const proposals = estimatedPrices([lv], rates, {
      indexFaktor: factor ?? null,
      auchMitPreis: instance.config.auchMitPreis === true,
    });
    const payload: EstimatedPricesPayload = {
      kind: 'schaetzpreise',
      block: instance.id,
      vorschlaege: proposals,
      auffaecherung: priceFan([lv], rates, { indexFaktor: factor ?? null }),
      ansaetze: rates.length,
      bericht: report,
    };
    return pricedLvOut(inputs, payload);
  },
});
