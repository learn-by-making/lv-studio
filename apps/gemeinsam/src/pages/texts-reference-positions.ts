/** The page of „Bezugspositionen finden“ (NE11.3) and the wording in the own settings (NE11.4). German words, English keys. */
export const TEXTS_REFERENCE_POSITIONS = {
  /** The tooltip of the step „Vorschläge“. */
  lead: 'Positionen, die auf eine frühere mit gleicher Einheit verweisen könnten. Der Baustein ändert das LV nicht; übernommen wird nur von Hand, je Vorschlag.',
  scope: 'Vergleichen',
  scopes: { gliederungspunkt: 'im selben Gliederungspunkt', lv: 'im ganzen LV' } as Record<string, string>,
  similarity: 'Mindestens gleich (%)',
  length: 'Langtext ab (Zeichen)',
  /** The settings' tooltip: the defaults. */
  defaults: (scope: string, percent: number, length: number) =>
    `Voreinstellung: ${scope}, ${percent} % gleiche Wörter, Langtexte ab ${length} Zeichen.`,
  notRun: 'Noch kein Lauf',
  none: 'Keine Vorschläge',
  noneTip: 'Mit diesen Einstellungen verweist keine Position auf eine andere.',
  count: (n: number) => (n === 1 ? 'Ein Vorschlag' : `${n} Vorschläge`),
  like: (oz: string, short: string) => `wie ${oz} ${short}`,
  shared: (percent: number, unit: string) => `${percent} % gleiche Wörter, Einheit ${unit || '(ohne)'}`,
  but: (text: string) => `jedoch ${text}`,
  becomes: 'Wird zu:',
  state: {
    offen: 'offen',
    uebernommen: 'übernommen',
    geaendert: 'Langtext seit dem Lauf geändert',
    fehlt: 'Position nicht mehr im LV',
    'ohne-lv': 'LV aus einer Datei',
  } as Record<string, string>,
  adopt: 'Übernehmen',
  adoptTip: (oz: string, target: string) => `Den Langtext von ${oz} als Verweis auf ${target} schreiben (von Hand, Strg+Z nimmt es zurück)`,
  undo: 'Zurücknehmen',
  undoTip: (oz: string) => `${oz} wieder ausgeschrieben`,
  /** The tooltip of „Wird zu:“. */
  wordingHere: 'Der Wortlaut steht in den Eigenen Einstellungen.',
  /** The own setting „Wortlaut einer Bezugsposition“. */
  wording: {
    title: 'Wortlaut einer Bezugsposition',
    insert: 'Feld einsetzen',
    fields: { oz: 'OZ der Bezugsposition', jedoch: 'Unterschied' } as Record<string, string>,
    fieldTip: (name: string) => `„${name}“ an der Schreibmarke einsetzen`,
    editor: 'Wortlaut',
    save: 'Sichern',
    reset: 'Voreinstellung',
    saved: 'Wortlaut gesichert.',
    preview: (text: string) => `Beispiel: ${text}`,
  },
};
