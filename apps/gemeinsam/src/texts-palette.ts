/**
 * The palette: own workflows and phases outside any
 * project. Plain German; Reiter lowers the buttons and headings and keeps the sentences.
 */
export const TEXTS_PALETTE = {
  title: 'Palette',
  lead: 'Workflows und Phasen, die sich wiederholen: einmal bauen, in die Palette legen, in jedem Projekt wieder einsetzen. Die Palette gehört zu diesem Browser, nicht zum Projekt; als Datei geht sie an Kolleginnen und Kollegen.',
  // Laying in
  intoTitle: 'In die Palette legen',
  workflowQuestion: 'Name des Workflows',
  workflowLead: 'Der Workflow, den der Baukasten gerade zeigt (in einem Workflow-Knoten: dessen Inneres). Was er nach außen gibt, bestimmt sein OUT; ohne OUT wird er ohne äußere Anschlüsse eingesetzt.',
  phaseQuestion: 'Phase',
  phaseLead: 'Eine Phase mit ihren Workflows für das offene Gewerk.',
  description: 'Beschreibung (freiwillig)',
  putIn: 'In die Palette legen',
  noProject: 'Kein Projekt geöffnet: eine Phase lässt sich erst aus einem Projekt in die Palette legen.',
  // The folders
  own: 'eigene',
  ownEmpty: 'Noch nichts in der Palette. Einen Workflow oder eine Phase hineinlegen, oder eine Palette-Datei laden.',
  examples: 'Beispiele',
  examplesLead: 'Mitgeliefert, nur zum Einsetzen: sie lassen sich nicht ändern oder entfernen.',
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
