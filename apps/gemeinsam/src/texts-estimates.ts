/** Schätzpreise bestätigen: visible words German, keys English. The tick ✓ stands for „bestätigt“. */
export const TEXTS_ESTIMATES = {
  title: 'Schätzpreise bestätigen',
  lead: 'Über ein Kabel stehen Schätzpreise schon im LV, bis zur Bestätigung als „geschätzt, unbestätigt“. Eine bestätigte Zeile gilt für ihren Preis; ein anderer Vorschlag nach dem Neurechnen ist wieder offen.',
  notRun: 'Noch keine Vorschläge: den Baustein neu rechnen.',
  selectAll: 'alle auswählen',
  selectRow: (oz: string) => `${oz} auswählen`,
  selected: (n: number) => `${n} ausgewählt`,
  confirmSelection: (n: number) => `✓ Auswahl bestätigen (${n})`,
  confirmAll: (n: number) => (n === 1 ? '✓ 1 bestätigen' : `✓ alle ${n} bestätigen`),
  revokeSelection: (n: number) => `Bestätigung zurücknehmen (${n})`,
  confirmedCount: (n: number) =>
    n === 1 ? '1 Schätzpreis bestätigt' : `${n} Schätzpreise bestätigt`,
  revokedCount: (n: number) =>
    n === 1
      ? 'Bestätigung für 1 Schätzpreis zurückgenommen'
      : `Bestätigung für ${n} Schätzpreise zurückgenommen`,
  shiftHint: 'Umschalt-Klick wählt einen Bereich.',
  columns: {
    pick: 'Auswahl',
    oz: 'OZ',
    shortText: 'Kurztext',
    unit: 'Einheit',
    price: 'Schätzpreis',
    range: 'Spanne',
    state: 'Stand',
    reason: 'Grundlage',
  },
  noProposal: 'kein Vorschlag',
  /** The marks: never colour alone — italic, a word, a tick. */
  open: 'geschätzt, unbestätigt',
  confirmed: 'geschätzt ✓',
  /** In a narrow LV column: the tick box says „unbestätigt“, the full words are in the tooltip. */
  openShort: 'geschätzt ☐',
  confirmedBy: (who: string, when: string) => `bestätigt von ${who} am ${when}`,
  openTitle: (block: string) => `Schätzpreis aus „${block}“, noch nicht bestätigt`,
  confirmedTitle: (block: string, who: string, when: string) =>
    `Schätzpreis aus „${block}“, bestätigt von ${who} am ${when}`,
  tickOpen: '☐',
  tickConfirmed: '☑',
  tickConfirm: (oz: string) => `${oz} bestätigen`,
  tickRevoke: (oz: string) => `Bestätigung von ${oz} zurücknehmen`,
  /** Counts in a foot, a summary or the export (a Hinweis, it stops nothing). */
  openCount: (n: number) =>
    n === 1 ? '1 Schätzpreis unbestätigt' : `${n} Schätzpreise unbestätigt`,
  exportHint: (n: number) =>
    `Hinweis: ${n === 1 ? '1 Schätzpreis' : `${n} Schätzpreise`} im LV unbestätigt — die Datei geht trotzdem; bestätigen in „Schätzpreise“.`,
};
