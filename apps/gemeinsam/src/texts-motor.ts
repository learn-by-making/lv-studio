/**
 * The words of the shared actions (`motor.ts`). Log lines are project data, so they read the
 * same whichever layout wrote them; the short answers go to the layout's toast as they are.
 */
export const TEXTS_MOTOR = {
  log: {
    rule: (label: string, value: string) => `Regel geändert: ${label} = ${value} (unbestätigt)`,
    ruleConfirmed: (label: string) => `Regel bestätigt: ${label}`,
    rulesConfirmed: 'Alle Regeln mit Wert bestätigt; leere bleiben leer',
    mapping: (column: string, field: string) => `Zuordnung: „${column}“ → ${field}`,
    block: (text: string) => `Baukasten: ${text}`,
  },
  empty: 'leer',
  added: (name: string) => `„${name}“ hinzugefügt`,
  /** The name of a Workflow put in from „Baustein hinzufügen“ (NF2), numbered when it is taken. */
  ownWorkflow: 'Eigener Workflow',
  attached: (name: string, on: string) => `„${name}“ hinzugefügt und mit „${on}“ verbunden`,
  connected: (a: string, b: string) => `${a} → ${b} verbunden`,
  removed: (name: string) => `„${name}“ entfernt`,
  solved: (a: string, b: string) => `Verbindung ${a} → ${b} gelöst`,
  renamed: (old: string, fresh: string) => `„${old}“ heißt jetzt „${fresh}“`,
  plannedRefuse: (name: string, d: string) => `„${name}“ ist noch nicht gebaut und kann nicht platziert werden. ${d}.`,
  preparingRefuse: (name: string) => `„${name}“ ist in Vorbereitung und nicht in der Beta enthalten; ein neuer kann nicht eingesetzt werden. Wo er schon im Workflow steht, läuft er weiter.`,
  workflowLoaded: 'Workflow geladen',
  presetLoaded: (name: string) => `Workflow „${name}“ geladen`,
  notWorkflow: 'Keine Workflow-Datei (format „lvstudio-workflow“ fehlt).',
  unknownBlocks: (ids: string) => `Unbekannte Bausteine: ${ids}. Nichts geladen.`,
  droppedLeft: (why: string) => `Workflow geladen; Verbindungen verworfen: ${why}`,
  /**
   * After a load, the same answer as the line above the LV (`LvStatusLine`): current only when
   * the main LV is current, „muss neu gerechnet werden“ while it is „nicht aktuell“, and „LV erzeugen“
   * while there is none.
   */
  filled: (name: string, as: string) => `${name}: als ${as} gelesen. Das LV ist aktuell.`,
  filledStale: (name: string, as: string) => `${name}: als ${as} gelesen. Das LV muss neu gerechnet werden.`,
  filledNoLv: (name: string, as: string) => `${name}: als ${as} gelesen. Noch kein LV: „LV erzeugen“ rechnet es.`,
  unknown: (name: string) =>
    `${name}: diese Dateiart kann LV-Studio nicht lesen. Gelesen werden CSV, XLSX, IFC, GAEB, Projektdateien (.lvstudio, .lvprojekt, .gbn), Workflows und Regelsätze (.json).`,
  exportEmpty: 'Ohne Positionen gibt es nichts zu exportieren.',
  kind: { raumliste: 'Raumliste', tuerliste: 'Türliste', einbauten: 'Einbauten', bim: 'IFC-Modell', list: 'Liste → Listen → LV', wallList: 'Bauteilliste → Mengenfächer' },
};
