import type { DefinitionKey, RelationKey } from './definitions.js';

/**
 * Text templates and unit prices per position.
 *
 * Templates are editable office property — they ship as a starting point, not
 * as a recommendation. Placeholders are filled in by `generate`:
 *   {Räume}      room numbers contributing to the position
 *   {Geschosse}  distinct storeys
 *   {Abzug}      the deduction threshold actually applied, with its unit
 */

export interface TextTemplate {
  shortText: string;
  longText: string;
}

export type TemplateSet = Record<DefinitionKey | RelationKey, TextTemplate>;

/** Short label per position, used in summaries and the rules screen. */
export const FINISH_LABEL: Record<DefinitionKey, string> = {
  screed: 'Zementestrich',
  screedSealed: 'Nutzestrich versiegelt',
  plasterWall: 'Putz Wand',
  plasterCeiling: 'Putz Decke',
  floorTiles: 'Bodenfliesen',
  wallTiles: 'Wandfliesen',
  tileSkirting: 'Fliesensockel',
  paintWall: 'Anstrich Wand',
  paintCeiling: 'Anstrich Decke',
  carpet: 'Teppich',
  linoleum: 'Linoleum',
  rubber: 'Kautschuk',
  woodSkirting: 'Sockelleiste Holz',
};

export function defaultTemplates(): TemplateSet {
  return {
    screed: {
      shortText: 'Zementestrich CT-C25-F4, schwimmend, d = 65 mm',
      longText:
        'Zementestrich CT-C25-F4 nach DIN EN 13813 als schwimmender Estrich auf Dämmschicht herstellen, Nenndicke 65 mm, Oberfläche geeignet zur Aufnahme des Bodenbelags lt. Raumbuch. Randdämmstreifen einbauen. Geschosse: {Geschosse}. Räume: {Räume}.',
    },
    screedSealed: {
      shortText: 'Nutzestrich geschliffen und versiegelt',
      longText:
        'Zementestrich als Nutzestrich maschinell schleifen, Staub entfernen und mit 2-K-Versiegelung farblos beschichten. Räume: {Räume}.',
    },
    plasterWall: {
      shortText: 'Kalkgipsputz Wand, einlagig, Q2',
      longText:
        'Kalkgipsputz als Innenwandputz, einlagig, d = 15 mm, Oberfläche Q2 geglättet, auf Mauerwerk. Wandhöhe bis Rohdecke. Öffnungen über {Abzug} werden abgezogen. Räume: {Räume}.',
    },
    plasterCeiling: {
      shortText: 'Kalkgipsputz Decke, einlagig, Q2',
      longText:
        'Kalkgipsputz als Deckenputz, einlagig, d = 10 mm, auf Stahlbeton, Oberfläche Q2. Räume: {Räume}.',
    },
    floorTiles: {
      shortText: 'Bodenfliesen Feinsteinzeug 60 × 60 cm, R10',
      longText:
        'Bodenfliesen Feinsteinzeug, Format 60 × 60 cm, Rutschhemmung R10, im Dünnbett auf Estrich verlegen, Fugenbreite 3 mm, Fugenfarbe grau. Räume: {Räume}.',
    },
    wallTiles: {
      shortText: 'Wandfliesen 30 × 60 cm, bis 2,00 m Höhe',
      longText:
        'Wandfliesen Steingut, Format 30 × 60 cm, weiß matt, im Dünnbett auf Putz verlegen, Höhe bis 2,00 m. Öffnungen über {Abzug} werden abgezogen. Räume: {Räume}.',
    },
    tileSkirting: {
      shortText: 'Fliesensockel h = 7 cm',
      longText:
        'Sockelfliesen h = 7 cm aus Bodenfliesenmaterial schneiden und im Dünnbett ansetzen, oberer Abschluss mit Fuge. Türöffnungen werden mit {Abzug} je Tür abgezogen. Räume: {Räume}.',
    },
    paintWall: {
      shortText: 'Dispersionsanstrich Wand, weiß, Nassabrieb Kl. 2',
      longText:
        'Dispersionsfarbe auf Putz, Grundanstrich und Schlussanstrich, Farbton weiß, Nassabriebklasse 2 nach DIN EN 13300. Öffnungen über {Abzug} werden abgezogen. Räume: {Räume}.',
    },
    paintCeiling: {
      shortText: 'Dispersionsanstrich Decke, weiß',
      longText:
        'Dispersionsfarbe auf Deckenputz, Grund- und Schlussanstrich, weiß. Räume: {Räume}.',
    },
    carpet: {
      shortText: 'Teppichboden Bahnenware, Schlingenpol, verklebt',
      longText:
        'Textiler Bodenbelag als Bahnenware, Schlingenpol, Polmaterial Polyamid, Brandverhalten Cfl-s1, vollflächig verkleben auf Estrich. Räume: {Räume}.',
    },
    linoleum: {
      shortText: 'Linoleum 2,5 mm, Bahnenware, verschweißt',
      longText:
        'Linoleum nach DIN EN ISO 24011, d = 2,5 mm, Bahnenware, vollflächig verkleben, Nähte thermisch verschweißen. Räume: {Räume}.',
    },
    rubber: {
      shortText: 'Kautschukbelag 3,0 mm, Bahnenware',
      longText: 'Kautschukbelag, d = 3,0 mm, Bahnenware, vollflächig verkleben. Räume: {Räume}.',
    },
    woodSkirting: {
      shortText: 'Sockelleiste Holz 60 × 16 mm, weiß lackiert',
      longText:
        'Sockelleiste Holz, 60 × 16 mm, weiß lackiert, an Wand befestigen, Ecken auf Gehrung. Türöffnungen werden mit {Abzug} je Tür abgezogen. Räume: {Räume}.',
    },
    frameWork: {
      shortText: 'Belag an Türzarge anarbeiten',
      longText:
        'Bodenbelag an vorhandene Türzargen anarbeiten, Belag passgenau zuschneiden und dicht an die Zarge anschließen. Betrifft {Türen} Tür(en). Räume: {Räume}.',
    },
    floorFixtureWork: {
      shortText: 'Bodenbelag an Einbauten anarbeiten',
      longText:
        'Bodenbelag an Einbauten im Boden anarbeiten, Belag passgenau aussparen und dicht anschließen. Betrifft {Türen} Einbau/Einbauten. Räume: {Räume}.',
    },
    ceilingFixtureWork: {
      shortText: 'Deckenanstrich an Einbauten anarbeiten',
      longText:
        'Deckenanstrich an Einbauten in der Decke anarbeiten, Ränder sauber abgrenzen. Betrifft {Türen} Einbau/Einbauten. Räume: {Räume}.',
    },
    transitionProfile: {
      shortText: 'Übergangsprofil bei Belagswechsel',
      longText:
        'Übergangsprofil im Türdurchgang bei Wechsel des Bodenbelags setzen, Höhenausgleich herstellen, Profil verdeckt befestigen. Betrifft {Türen} Durchgang/Durchgänge. Räume: {Räume}.',
    },
  };
}

export type PriceSet = Record<DefinitionKey | RelationKey, number | null>;

/**
 * Placeholder unit prices in €. Estimates for the X82 export and the running
 * total — the UI marks them as such, and `null` stays `null` rather than
 * quietly becoming a zero-price position.
 */
export function defaultPrices(): PriceSet {
  return {
    screed: 28.5,
    screedSealed: 18,
    plasterWall: 24,
    plasterCeiling: 27,
    floorTiles: 78,
    wallTiles: 72,
    tileSkirting: 14.5,
    paintWall: 9.8,
    paintCeiling: 11.2,
    carpet: 42,
    linoleum: 46.5,
    rubber: null,
    woodSkirting: 12.8,
    // The relation positions ship without a price: there is no plausible
    // placeholder for „per metre of frame worked to" that would not be a
    // guess, and a missing price is a statement.
    frameWork: null,
    transitionProfile: null,
    floorFixtureWork: null,
    ceilingFixtureWork: null,
  };
}
