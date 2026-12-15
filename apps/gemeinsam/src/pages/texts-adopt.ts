/** The page of „Übernehmen“ (NE8.3). Visible words German, keys English. */
export const TEXTS_ADOPT = {
  /** The tooltip of the step's tab (NF8b: an explanation is a tooltip, never a sentence on the surface). */
  stepTip: 'Jede Position einer Vorlage übernehmen, prüfen oder verwerfen; was nicht gewählt ist, geht nicht hinaus.',
  noTemplate: 'Keine Vorlage',
  noTemplateTip:
    'An IN ein LV als GAEB-Datei laden oder ein gelesenes LV mit dem Eingang „LV“ verbinden. Vorlagen der Vorlagenbibliothek stehen in „Eigenschaften“.',
  template: 'Vorlage',
  from: {
    baustein: 'im Baustein gehalten',
    ablage: 'aus der Ablage',
    kabel: 'am Eingang angekommen',
  } as Record<string, string>,
  templateLine: (name: string, from: string, n: number) =>
    `„${name}“ · ${from} · ${n} ${n === 1 ? 'Position' : 'Positionen'}`,
  unreadable: (name: string, why: string) => `„${name}“ ist kein lesbares LV: ${why}`,
  counts: (u: number, p: number, v: number, o: number) =>
    `${u} übernehmen · ${p} prüfen · ${v} verwerfen · ${o} nicht gewählt`,
  columns: { oz: 'OZ', short: 'Kurztext', unit: 'Einheit', decision: 'Entscheidung' },
  decisions: { uebernehmen: 'übernehmen', pruefen: 'prüfen', verwerfen: 'verwerfen' } as Record<
    string,
    string
  >,
  decide: (word: string, oz: string) => `${oz}: ${word}`,
  takeBack: (word: string, oz: string) => `${oz}: „${word}“ zurücknehmen`,
  missingSign: '–',
  missing: 'fehlt',
};
