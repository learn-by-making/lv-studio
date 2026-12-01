import type { DataField, FormSheet, FormFieldEntry, PdfField } from './types.js';

/**
 * A Formblatt from a fillable PDF: one form field per PDF field, each
 * assignment **proposed** from the field's name and marked as such.
 *
 * The match is by words, not by meaning: „Vergabe-Nr." finds Vergabenummer,
 * „Datum" finds nothing (which date?). A field with no clear match stays
 * `offen`; two equally good matches are not decided either. Checkboxes are
 * never assigned — which answer ticks them is the office's decision.
 */

function standard(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '');
}

/** Words other forms use for a Datenliste field (beside its label). */
const SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  bauvorhaben: ['Bauvorhaben', 'Baumaßnahme', 'Maßnahme', 'Bezeichnung der Maßnahme', 'Objekt'],
  bauort: ['Bauort', 'Ort der Ausführung', 'Ausführungsort', 'Baustelle'],
  bauabschnitt: ['Bauabschnitt', 'BA'],
  gewerk: ['Gewerk', 'Leistung', 'Fachlos', 'Leistungsbereich'],
  auftraggeber: ['Auftraggeber', 'AG', 'Bauherr', 'Bauherrin'],
  auftraggeberAnschrift: ['Anschrift Auftraggeber', 'Anschrift des Auftraggebers'],
  vergabestelle: ['Vergabestelle'],
  planer: ['Planer', 'Architekt', 'Entwurfsverfasser', 'Planverfasser'],
  bearbeiter: ['Bearbeiter', 'Sachbearbeiter', 'Ansprechpartner'],
  vergabenummer: ['Vergabenummer', 'Vergabe-Nr', 'Vergabenr', 'Aktenzeichen', 'Az'],
  vergabeart: ['Vergabeart', 'Verfahrensart', 'Vergabeverfahren'],
  angebotsfrist: [
    'Angebotsfrist',
    'Ablauf der Angebotsfrist',
    'Einreichungsfrist',
    'Eröffnungstermin',
  ],
  ausfuehrungBeginn: ['Ausführungsbeginn', 'Beginn der Ausführung', 'Baubeginn'],
  ausfuehrungEnde: ['Ausführungsende', 'Fertigstellung', 'Ende der Ausführung'],
  lvNetto: ['Kostenschätzung', 'geschätzter Auftragswert', 'Auftragswert', 'Schätzwert'],
  lvPositionen: ['Anzahl Positionen'],
};

export interface FieldProposal {
  key: string | null;
  /** „Name enthält „Vergabe-Nr“" or why there is none. */
  grund: string;
}

/** The best Datenliste field for a form field name, if one is clearly best. */
export function proposalFor(fieldName: string, list: readonly DataField[]): FieldProposal {
  // The last part of a qualified name carries the meaning („Seite1.Kopf.Vergabenummer").
  const part = fieldName.split('.').pop() ?? fieldName;
  const n = standard(part);
  if (n === '') return { key: null, grund: 'Feldname ohne Buchstaben' };
  let best: { key: string; punkte: number; wort: string }[] = [];
  for (const f of list) {
    const words = [f.label, f.key.replace(/^eigen:/, ''), ...(SYNONYMS[f.key] ?? [])];
    for (const w of words) {
      const nw = standard(w);
      if (nw.length < 2) continue;
      const items =
        nw === n
          ? 3
          : nw.length >= 5 && n.includes(nw)
            ? 2
            : n.length >= 5 && nw.includes(n)
              ? 1
              : 0;
      if (items === 0) continue;
      const soFar = best[0]?.punkte ?? 0;
      if (items > soFar) best = [{ key: f.key, punkte: items, wort: w }];
      else if (items === soFar && !best.some((b) => b.key === f.key))
        best.push({ key: f.key, punkte: items, wort: w });
    }
  }
  if (best.length === 0) return { key: null, grund: 'kein passendes Feld der Datenliste' };
  if (best.length > 1) {
    return { key: null, grund: `mehrdeutig: ${best.map((b) => b.key).join(', ')}` };
  }
  const b = best[0] as { key: string; punkte: number; wort: string };
  return {
    key: b.key,
    grund: b.punkte === 3 ? `Name „${part}“ = „${b.wort}“` : `Name „${part}“ enthält „${b.wort}“`,
  };
}

/** A Formblatt from the fields of a fillable PDF. */
export function formSheetFromPdf(
  id: string,
  name: string,
  pdf: { datei: string; pruefsumme: string; seiten: number; felder: readonly PdfField[] },
  list: readonly DataField[],
): FormSheet {
  const fields: FormFieldEntry[] = [];
  for (const p of pdf.felder) {
    if (p.typ === 'schaltflaeche') continue;
    if (p.typ === 'unterschrift') {
      fields.push({
        name: p.name,
        quelle: { art: 'hand' },
        pflicht: false,
        zuordnung: 'vorgeschlagen',
        pdfTyp: p.typ,
      });
      continue;
    }
    const v = p.typ === 'ankreuzen' ? { key: null } : proposalFor(p.name, list);
    fields.push({
      name: p.name,
      quelle: v.key ? { art: 'daten', key: v.key } : { art: 'offen' },
      pflicht: !p.nurLesen,
      zuordnung: 'vorgeschlagen',
      pdfTyp: p.typ,
      ...(p.ein ? { pdfEin: p.ein } : {}),
    });
  }
  return {
    id,
    name,
    kennung: '',
    beschreibung: `Aus der PDF-Datei ${pdf.datei} gelesen (${pdf.felder.length} Felder). Zuordnungen sind Vorschläge nach dem Feldnamen.`,
    felder: fields,
    pdf: { datei: pdf.datei, pruefsumme: pdf.pruefsumme, seiten: pdf.seiten },
    herkunft: 'eigene',
  };
}
