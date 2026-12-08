/** The words of „Eigene Einstellungen“ (KA2.7): what holds for every project of the office, not for one. */
export const TEXTS_OWN_SETTINGS = {
  title: 'Eigene Einstellungen',
  lead: 'Was für alle Projekte des Büros gilt, nicht für eines: die Vorlagenbibliothek, der eigene Regelsatz, die Bauteilvorgaben und die Preisdatenbank. Sie sind keine Bausteine; die Bausteine lesen sie. Sie liegen in diesem Browser und lassen sich als Datei mitnehmen.',
  open: 'öffnen',
  library: 'Vorlagenbibliothek',
  libraryLead: 'Büro-Standard-LVs, Positionen und Textbausteine. Ins LV kommen sie über den Baustein „Übernehmen“, der die Vorlagen hier wählt, ohne Menge und Preis.',
  components: 'Bauteilvorgaben',
  componentsLead: 'Was ein Bauteil können muss: ein Katalog je Bauteiltyp, Vorgaben aus Unterlagen mit Herkunft, ein Leitfabrikat nur mit Kriterien.',
  priceDatabase: 'Preisdatenbank',
  priceDatabaseLead: 'Preise vergangener Vergaben mit Bieter, Angebotsdatum und Preisindex. Hinein kommen sie mit dem Baustein „In Preisdatenbank übernehmen“, nur auf Klick.',
  /** „Übernehmen“: the templates it takes from the Vorlagenbibliothek, in the node's settings. */
  choice: {
    title: 'Vorlagen aus der Vorlagenbibliothek',
    lead: (n: number) =>
      n === 0
        ? 'Keine Vorlage gewählt. Angekreuzte Vorlagen gehen ohne Menge und Preis ins LV, ihre Textbausteine als Text.'
        : `${n === 1 ? 'Eine Vorlage' : `${n} Vorlagen`} gewählt: ohne Menge und Preis ins LV, Textbausteine als Text.`,
    empty: 'Die Vorlagenbibliothek ist leer. Vorlagen werden in den Eigenen Einstellungen eingelesen.',
    gone: (id: string) => `„${id}“ ist nicht mehr in der Bibliothek`,
    openLibrary: 'Vorlagenbibliothek öffnen',
  },
};
