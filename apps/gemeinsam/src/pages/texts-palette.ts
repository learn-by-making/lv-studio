/**
 * The palette: own workflows and phases outside any
 * project. Plain German; Reiter lowers the buttons and headings and keeps the sentences.
 */
export const TEXTS_PALETTE = {
  // Laying in
  intoTitle: 'In die Palette legen',
  workflowQuestion: 'Name des Workflows',
  /** The tooltips of the two „In die Palette legen“ (NF8b: what a button does is its tooltip). */
  workflowTip: 'Der Workflow, den der Baukasten gerade zeigt (in einem Workflow: dessen Inneres). Was er nach außen gibt, bestimmt sein OUT; ohne OUT wird er ohne äußere Anschlüsse eingesetzt.',
  phaseQuestion: 'Phase',
  phaseTip: 'Eine Phase mit ihren Workflows für das offene Gewerk.',
  description: 'Beschreibung (freiwillig)',
  putIn: 'In die Palette legen',
  /** Without a project no phase can be laid in: the state; why, its tooltip. */
  noProject: 'Kein Projekt geöffnet',
  noProjectTip: 'Eine Phase lässt sich erst aus einem Projekt in die Palette legen.',
  // The folders
  own: 'eigene',
  ownEmpty: 'leer',
  examples: 'Beispiele',
  columns: { name: 'Name', kind: 'Art', date: 'Datum', content: 'Inhalt', action: 'Aktion' },
  kind: { workflow: 'Workflow', phase: 'Phase' },
  blocks: (n: number) => `${n} Baustein${n === 1 ? '' : 'e'}`,
  workflows: (n: number) => `${n} Workflow${n === 1 ? '' : 's'}`,
  ownWith: (n: number) => `${n} eigene${n === 1 ? 'r' : ''} Baustein${n === 1 ? '' : 'e'} dabei`,
  // Actions
  insert: 'Einsetzen',
  passOn: 'Als Datei weitergeben',
  passOnAll: 'Ganze Palette als Datei weitergeben',
  loadFile: 'Datei laden',
  remove: 'Entfernen',
  removeYes: 'Ja, entfernen',
  nothingToPassOn: 'Die Palette ist leer: nichts weiterzugeben.',
  passedOn: (file: string) => `${file} gespeichert`,
  messages: 'Hinweise zur letzten Aktion',
  savedProblem: 'Gespeicherte Palette',
};
