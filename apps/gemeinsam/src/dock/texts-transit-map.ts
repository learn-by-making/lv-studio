/** The Fahrplan: visible words German, keys English. */
export const TEXTS_TRANSIT_MAP = {
  title: 'Fahrplan',
  views: 'Richtung des Fahrplans',
  horizontal: 'Fahrplan waagerecht (wie ein U-Bahn-Plan)',
  vertical: 'Fahrplan senkrecht (wie ein Dateibaum)',
  horizontalSign: '⇆',
  verticalSign: '⇅',
  noProject: 'Kein Projekt geöffnet.',
  /** The row under the head: where the Fahrplan stands. */
  level: 'Ebene',
  noTrade: 'projektweit',
  noWorkflows: 'In diesem Gewerk ist noch kein Workflow eingeschaltet.',
  area: (trade: string) => `Fahrplan von ${trade}`,
  transfer: (what: string, from: string, to: string) => `${what}: von ${from} nach ${to}`,
  line: (label: string, state: string) => `Workflow ${label}: ${state}. Öffnen`,
  station: (label: string, state: string, work: boolean, junction: boolean) =>
    `${label}: ${state}${work ? ', Arbeitsbaustein' : ''}${junction ? ', Knoten' : ''}. Öffnen`,
  /** The small key under the map: the shapes, each with one word. */
  legend: 'Zeichen',
  keys: {
    station: 'Station',
    work: 'Arbeitsbaustein (Oberfläche)',
    junction: 'Knoten (teilt sich, läuft zusammen)',
    check: 'Prüfpunkt',
    transfer: 'an anderen Workflow',
    end: 'Endstation',
  },
  /**
   * The Fahrplan of the frame: lines by family (the 14
   * families of the Baukasten, their names from `FAMILIES`), stops by their group, the LVZ as one long
   * stop. The signs and the legend's words are here.
   */
  net: {
    area: (workflow: string) => `Fahrplan von ${workflow}`,
    empty: 'In diesem Workflow ist noch kein Baustein.',
    kinds: {
      eingang: 'Eingang',
      uebersetzt: 'übersetzt',
      arbeit: 'Arbeitsstation',
      ausgabe: 'Ausgabe',
      kapsel: 'LV, eine lange Station',
    } as Record<string, string>,
    signs: { hand: '✎', stale: '!', fresh: '●', error: '⊗' },
    signWords: { hand: 'von Hand bearbeitet', stale: 'muss aktualisiert werden', fresh: 'neuer Stand', error: 'fehlt etwas' },
    file: {
      in: 'Hier kommt eine Datei herein.',
      out: 'Hier liegt eine Datei. Sie kann heruntergeladen werden.',
      unwritten: 'Datei noch nicht geschrieben',
    },
    /** A stop's accessible name: its name, its kind, its node, its state and its signs in words. */
    stop: (label: string, kind: string, node: string | null, state: string, signs: string[]) =>
      `${label}, ${kind}${node ? `, in ${node}` : ''}: ${[state, ...signs].join(', ')}. Öffnen`,
    line: (letter: string, name: string) => `Linie ${letter}: ${name}`,
    legend: {
      lines: 'Linien',
      /** The neutral line (KB3): a stop without a family and without wires. */
      neutral: 'ohne Datenart',
      stops: 'Stationen',
      signs: 'Zeichen',
      dotted: 'Strecke gepunktet: veraltet',
      file: 'Datei zum Herunterladen',
      unwritten: 'gestrichelt: nicht geschrieben',
    },
  },
};
