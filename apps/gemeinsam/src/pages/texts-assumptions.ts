/** Begründete Annahmen und Annahmen-Register. */
export const TEXTS_ASSUMPTIONS = {
  title: 'Annahme aus Mengenverhältnis',
  position: 'Position',
  ratio: 'Verhältnis',
  unit: 'Einheit des Verhältnisses',
  reference: 'Bezugsmenge',
  referenceText: 'Bezug',
  provenance: 'Woher das Verhältnis kommt',
  provenancePlace: 'z. B. Median aus 4 eigenen Projekten, Spanne 0,009–0,016',
  roundUp: 'auf ganze Einheiten aufrunden',
  delivers: 'Wer liefert die echte Zahl',
  until: 'Bis wann',
  previewEmpty: 'keine Menge',
  previewEmptyTip: 'Verhältnis und Bezugsmenge eintragen: ohne beides keine Menge.',
  set: 'Als Annahme setzen',
  /** What „Als Annahme setzen“ does, as its tooltip (NF8b). */
  setTip:
    'Verhältnis × eigene Bezugsmenge wird ein Handwert mit dem ganzen Rechenweg als Grund; kommt die echte Zahl aus der Quelle, entsteht ein Konflikt, nichts wird still ersetzt. Der Rechenweg bleibt in LV-Studio: er steht weder in der GAEB-Datei noch im Bieter-PDF.',
  wasSet: (oz: string, quantity: string, unit: string) => `${oz}: ${quantity} ${unit} als Annahme gesetzt.`,
  register: 'Annahmen-Register',
  registerEmpty: 'keine Annahme',
  columns: { oz: 'OZ', shortText: 'Kurztext', quantity: 'Menge', invoice: 'Rechenweg', delivers: 'liefert', until: 'bis', state: 'Stand' },
  nobody: 'niemand genannt',
  state: { open: 'offen', conflict: 'Konflikt', conflictTip: 'Die Quelle hat eine Zahl.', replaced: 'abgelöst' },
  toPosition: 'zur Position',
};
