import { type ReferenceProduct, knownFrom, manufacturerTextFromFile, neutralise } from '@lv-studio/produkte';
import { valuesOf } from '@lv-studio/workflow';
import { productPayloadsAt } from '../liste-read.js';
import { bytesOf, equivalencePhrase, heldFilesOf, tagged } from '../module-results-run.js';
import type { ManufacturerTextPayload, NeutralisedPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const herstellertexteNeutralisierenBehaviour = defineBehaviour('herstellertexte-neutralisieren', {
  wireFrom: ['liste'],
  /**
   * The held manufacturer texts and the text on the input, out as proposals. Each held file is
   * read once (`herstellertext` payloads: the Herstellertexte as read); every text, held or
   * arrived, is neutralised (`neutralisiert` payloads). Every name not ticked in the block's config
   * (`nennen: string[]`) is removed; a ticked one keeps its place and gets the office phrase once.
   * Nothing is written anywhere: the result is a proposal on the `text` port.
   */
  runner: (context) => ({ instance, inputs }) => {
    const read = heldFilesOf(context, instance.id).map(
      (d): ManufacturerTextPayload => ({
        kind: 'herstellertext',
        herstellertext: manufacturerTextFromFile(bytesOf(d), d.name),
      }),
    );
    const texts: { quelle: string; text: string }[] = read.map(({ herstellertext: h }) => ({
      quelle: h.quelle,
      text: h.text,
    }));
    for (const value of valuesOf<unknown>(inputs, 'text')) {
      if (typeof value === 'string') texts.push({ quelle: 'Text', text: value });
      else if (tagged<ManufacturerTextPayload>([value], 'herstellertext').length > 0) {
        const h = (value as ManufacturerTextPayload).herstellertext;
        texts.push({ quelle: h.quelle, text: h.text });
      }
    }
    if (texts.length === 0) {
      throw new Error('Keine Herstellertexte im Baustein geladen und kein Text angekommen.');
    }
    const fromList = productPayloadsAt(inputs).flatMap((p) => p.liste);
    // The planner's choice in the Produktmatrix: its row joins the
    // list, and every candidate's names are known, so all of them are removed.
    const choice = instance.config.matrixWahl as
      | { leitfabrikat?: ReferenceProduct; bekannt?: { hersteller?: string[]; produkte?: string[] } }
      | undefined;
    const list = choice?.leitfabrikat ? [...fromList, choice.leitfabrikat] : fromList;
    const fromListKnown = knownFrom(list);
    const known = {
      hersteller: [...(fromListKnown.hersteller ?? []), ...(choice?.bekannt?.hersteller ?? [])],
      produkte: [...(fromListKnown.produkte ?? []), ...(choice?.bekannt?.produkte ?? [])],
    };
    const name = Array.isArray(instance.config.nennen)
      ? (instance.config.nennen as unknown[]).filter((n): n is string => typeof n === 'string')
      : [];
    const neutralised = texts.map(
      (t): NeutralisedPayload => ({
        kind: 'neutralisiert',
        quelle: t.quelle,
        neutralisierung: neutralise(t.text, {
          bekannt: known,
          leitfabrikate: list,
          nennen: name,
          gleichwertig: equivalencePhrase(context, instance.config),
        }),
      }),
    );
    return { text: [...read, ...neutralised] };
  },
});
