/** „Phasen bearbeiten“, plain German; Reiter lowers the buttons and headings. */
export const TEXTS_PHASES = {
  title: 'Phasen bearbeiten',
  lead: 'Die Phasen gruppieren die Workflows des Projekts. Sie stehen in der Projektdatei; jede Änderung kommt ins Protokoll. Entfernen lässt sich nur eine leere Phase.',
  /** The short entry where phases are shown (a button beside them, a menu line). */
  open: 'Phasen bearbeiten …',
  columns: { number: 'Nr.', name: 'Name', workflows: 'Workflows', order: 'Reihenfolge', remove: '' },
  nameOf: (name: string) => `Name der Phase „${name}“`,
  workflows: (n: number) => (n === 0 ? 'leer' : n === 1 ? '1 Workflow' : `${n} Workflows`),
  up: 'hoch',
  down: 'runter',
  upOf: (name: string) => `„${name}“ nach oben`,
  downOf: (name: string) => `„${name}“ nach unten`,
  remove: 'entfernen',
  removeOf: (name: string) => `„${name}“ entfernen`,
  removeQuestion: (name: string) => `Phase „${name}“ entfernen?`,
  newName: 'Name der neuen Phase',
  newPlaceholder: 'z. B. Bauüberwachung',
  create: 'Phase anlegen',
  created: (name: string) => `Phase „${name}“ angelegt.`,
  renamed: (name: string) => `Phase heißt jetzt „${name}“.`,
  removed: (name: string) => `Phase „${name}“ entfernt.`,
  noProject: 'Kein Projekt geöffnet.',
  /** Workflows einer Phase zuordnen. */
  assignTitle: 'Workflows zuordnen',
  assignLead: 'Ein Workflow steht in der Phase seiner Art, bis er einer anderen zugeordnet wird. Hier: das offene Gewerk und die projektweiten Workflows.',
  assignColumns: { workflow: 'Workflow', phase: 'Phase' },
  phaseOf: (title: string) => `Phase von „${title}“`,
  /** Beside the phase of a workflow whose phase is locked (the LV-Erstellung always); the reason is its tooltip. */
  locked: 'gesperrt',
  assigned: (title: string, phase: string) => `„${title}“ steht jetzt in „${phase}“.`,
  noWorkflows: 'Keine Workflows in diesem Gewerk.',
};
