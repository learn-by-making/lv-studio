/** The words of „Eigene Einstellungen“ (KA2.7): what holds for every project of the office, not for one. */
export const TEXTS_OWN_SETTINGS = {
  open: 'öffnen',
  library: 'Vorlagenbibliothek',
  components: 'Bauteilvorgaben',
  priceDatabase: 'Preisdatenbank',
  /** „Übernehmen“: the templates it takes from the Vorlagenbibliothek, in the node's settings. */
  choice: {
    title: 'Vorlagen aus der Vorlagenbibliothek',
    /** The state in words; what a ticked template brings is the tooltip (`chosenTip`). */
    chosen: (n: number) => (n === 0 ? 'keine Vorlage gewählt' : n === 1 ? 'eine Vorlage gewählt' : `${n} Vorlagen gewählt`),
    chosenTip: 'Angekreuzte Vorlagen gehen ohne Menge und Preis ins LV, ihre Textbausteine als Text.',
    empty: 'Vorlagenbibliothek leer',
    emptyTip: 'Vorlagen werden in den Eigenen Einstellungen eingelesen.',
    gone: (id: string) => `„${id}“ ist nicht mehr in der Bibliothek`,
    openLibrary: 'Vorlagenbibliothek öffnen',
  },
};
