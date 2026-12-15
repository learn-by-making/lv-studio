/** Schätzpreise bestätigen: visible words German, keys English. The tick ✓ stands for „bestätigt“. */
export const TEXTS_ESTIMATES = {
  title: 'Schätzpreise bestätigen',
  /** No proposals yet: the state, and the way in its tooltip. */
  notRun: 'noch keine Vorschläge',
  notRunTip: 'Den Baustein neu rechnen.',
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
  /** The tooltip of the count of selected rows. */
  shiftHint: 'Umschalt-Klick wählt einen Bereich.',
  /** The block's price basis on its page (NB4.6); the Preisdatenbank's words are `priceDatabase`'s. */
  baseTitle: 'Preisbasis',
  withPrice: 'auch für Positionen mit Preis vorschlagen',
  /** „Schätzpreise übernehmen“ (NB4.5): the confirmed ones into the LV as EPs by hand. */
  adopt: (n: number) => `Schätzpreise übernehmen (${n})`,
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
  /** A confirmed row whose price is in the LV as its EP by hand (after „Schätzpreise übernehmen“). */
  taken: 'übernommen',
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
  /** The export's state (`openCount`), what it means in its tooltip. */
  exportTip: 'Die Datei geht trotzdem; bestätigen in „Schätzpreise“.',
};
