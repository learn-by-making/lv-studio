import type { PositionKind, SubjectKind } from '@lv-studio/lv-model';

/**
 * `lvstudio-lv/1` — the LV as outside tools read it (bauablauf-4d: component → position →
 * Vorgang → week; 5D: costs per Kostengruppe and Bauabschnitt).
 *
 * The project files (`.gbn`, `.lvstudio`) are internal and versioned (`gbn/*`); this file is
 * the stable face. It is written from a migrated project, so a newer `gbn/*` changes nothing
 * here; a change of meaning gets a new format number. Read-only: nothing comes back through it
 * (proposals go the other way, as a file the app imports and merges).
 *
 * Missing stays missing: `menge`, `einheitspreis`, `auftragspreis` and `kostengruppe` are `null`
 * when the project does not know them — never 0, never a proposal presented as decided.
 */
export const LV_JSON_FORMAT = 'lvstudio-lv/1' as const;

export interface LvJsonQuantityRow {
  /** What the row is about (`raum`, `tuer`, `einbau`, `bauteil`). */
  bezug: SubjectKind;
  /** The subject's id: room number, door number, component id as the source named it. */
  id: string;
  name: string;
  geschoss: string;
  /** The row's quantity in the position's unit (for a lump sum: in its basis unit). */
  menge: number;
  /** Model component, e.g. an IFC GlobalId (gbn/13). Absent when the row names none. */
  elementId?: string;
  /** Construction section, e.g. `BA2` (gbn/13). */
  bauabschnitt?: string;
  /** Further properties as the source named them, passed through unchanged (gbn/13). */
  merkmale?: Record<string, string>;
  /**
   * The row's share of the position: `menge` ÷ Σ of the rows' quantities, six decimals. Absent when
   * the rows have no positive sum (then there is no share to state).
   */
  anteil?: number;
}

export interface LvJsonContractPrice {
  /** € per unit as awarded (X86) or offered by the chosen bidder (X84). */
  wert: number;
  quelle: 'x86' | 'x84';
  datei: string;
  /** The bidder as the planner named them; GAEB files carry no element this reader reads. */
  bieter?: string;
}

export interface LvJsonCostGroup {
  /** Three-digit DIN 276 group, e.g. `352`. */
  kg: string;
  /** Where it was set: on the position, its title, or the whole LV (`feld`: on the position data). */
  ebene: 'position' | 'titel' | 'lv' | 'feld';
  /** Always `planer`: only the planner's entries are exported, never a proposal. */
  herkunft: 'planer';
}

export interface LvJsonPosition {
  key: string;
  oz: string;
  /** First part of the OZ, as written (`6` in `6.01.0010`); `null` for an OZ without that shape. */
  los: string | null;
  titel: { key: string; name: string | null };
  art: PositionKind;
  kurztext: string;
  einheit: string;
  /** `null` when the quantity is missing or the kind has none — never the placeholder 0. */
  menge: number | null;
  mengeFehlt: boolean;
  /** The LV's own unit price (estimate or entered), `null` when there is none. */
  einheitspreis: number | null;
  auftragspreis: LvJsonContractPrice | null;
  kostengruppe: LvJsonCostGroup | null;
  mengenzeilen: LvJsonQuantityRow[];
  /**
   * The Prüfmarken set by hand on the position (gbn/21), open and done, as the project keeps them.
   * Absent when it has none. Internal notes: no GAEB file, PDF or CSV carries them.
   */
  pruefmarken?: LvJsonCheckMark[];
}

/** A Prüfmarke set by hand: on the position (`feld` absent) or on one of its values. */
export interface LvJsonCheckMark {
  id: string;
  /** The value it sits on (`quantity`, `unitPrice`, `shortText`, `longText`, `unit`). */
  feld?: string;
  notiz?: string;
  /** ISO timestamp: when it was set. */
  am: string;
  /** ISO timestamp: when it was set „erledigt“; absent while open. */
  erledigt?: string;
  /** Set by the app, not by hand (gbn/22): `duplikat` (the position is a copy). Absent: by hand. */
  art?: string;
}

export interface LvJsonLv {
  /** The Spur's id in an `.lvstudio`; `null` for a single `.gbn` project. */
  spur: string | null;
  name: string;
  gewerk: string | null;
  /** The Gewerk's lot number, else the one lot all OZ share, else `null`. */
  los: string | null;
  positionen: LvJsonPosition[];
  /** What the planner should know about this LV's export (unmatched prices, open KG …). */
  hinweise: string[];
  /**
   * The award as the Abrechnung records it (0056): contractor, date, where the prices came from.
   * Absent when the Spur has no Auftrags-LV.
   */
  auftrag?: { auftragnehmer: string; datum: string | null; quelle: string };
}

export interface LvJson {
  format: typeof LV_JSON_FORMAT;
  projekt: { name: string; datei: string; projektformat: string };
  waehrung: 'EUR';
  /** The price files read, in the order they were applied. */
  auftragsdateien: { datei: string; quelle: 'x86' | 'x84'; bieter?: string }[];
  lvs: LvJsonLv[];
  hinweise: string[];
}

const TEXT = { type: 'string' } as const;
const TEXT_OR_NULL = { type: ['string', 'null'] } as const;
const NUMBER_OR_NULL = { type: ['number', 'null'] } as const;

/** JSON Schema (2020-12) of the file, for anybody reading it. */
export const LV_JSON_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: LV_JSON_FORMAT,
  title: 'LV-Studio LV (Lese-Export)',
  type: 'object',
  required: ['format', 'projekt', 'waehrung', 'auftragsdateien', 'lvs', 'hinweise'],
  properties: {
    format: { type: 'string', const: LV_JSON_FORMAT },
    projekt: {
      type: 'object',
      required: ['name', 'datei', 'projektformat'],
      properties: { name: TEXT, datei: TEXT, projektformat: TEXT },
    },
    waehrung: { type: 'string', const: 'EUR' },
    auftragsdateien: {
      type: 'array',
      items: {
        type: 'object',
        required: ['datei', 'quelle'],
        properties: { datei: TEXT, quelle: { enum: ['x86', 'x84'] }, bieter: TEXT },
      },
    },
    hinweise: { type: 'array', items: TEXT },
    lvs: {
      type: 'array',
      items: {
        type: 'object',
        required: ['spur', 'name', 'gewerk', 'los', 'positionen', 'hinweise'],
        properties: {
          spur: TEXT_OR_NULL,
          name: TEXT,
          gewerk: TEXT_OR_NULL,
          los: TEXT_OR_NULL,
          hinweise: { type: 'array', items: TEXT },
          auftrag: {
            type: 'object',
            required: ['auftragnehmer', 'datum', 'quelle'],
            properties: { auftragnehmer: TEXT, datum: TEXT_OR_NULL, quelle: TEXT },
          },
          positionen: {
            type: 'array',
            items: {
              type: 'object',
              required: [
                'key',
                'oz',
                'los',
                'titel',
                'art',
                'kurztext',
                'einheit',
                'menge',
                'mengeFehlt',
                'einheitspreis',
                'auftragspreis',
                'kostengruppe',
                'mengenzeilen',
              ],
              properties: {
                key: TEXT,
                oz: TEXT,
                los: TEXT_OR_NULL,
                titel: {
                  type: 'object',
                  required: ['key', 'name'],
                  properties: { key: TEXT, name: TEXT_OR_NULL },
                },
                art: {
                  enum: [
                    'normal',
                    'bedarf',
                    'wahl',
                    'zulage',
                    'ausfuehrungsbeschreibung',
                    'text',
                    'dokument',
                  ],
                },
                kurztext: TEXT,
                einheit: TEXT,
                menge: NUMBER_OR_NULL,
                mengeFehlt: { type: 'boolean' },
                einheitspreis: NUMBER_OR_NULL,
                auftragspreis: {
                  oneOf: [
                    { type: 'null' },
                    {
                      type: 'object',
                      required: ['wert', 'quelle', 'datei'],
                      properties: {
                        wert: { type: 'number' },
                        quelle: { enum: ['x86', 'x84'] },
                        datei: TEXT,
                        bieter: TEXT,
                      },
                    },
                  ],
                },
                kostengruppe: {
                  oneOf: [
                    { type: 'null' },
                    {
                      type: 'object',
                      required: ['kg', 'ebene', 'herkunft'],
                      properties: {
                        kg: { type: 'string', pattern: '^\\d{3}$' },
                        ebene: { enum: ['position', 'titel', 'lv', 'feld'] },
                        herkunft: { const: 'planer' },
                      },
                    },
                  ],
                },
                mengenzeilen: {
                  type: 'array',
                  items: {
                    type: 'object',
                    required: ['bezug', 'id', 'name', 'geschoss', 'menge'],
                    properties: {
                      bezug: { enum: ['raum', 'tuer', 'einbau', 'bauteil'] },
                      id: TEXT,
                      name: TEXT,
                      geschoss: TEXT,
                      menge: { type: 'number' },
                      elementId: TEXT,
                      bauabschnitt: TEXT,
                      anteil: { type: 'number', minimum: 0 },
                      merkmale: { type: 'object', additionalProperties: TEXT },
                    },
                  },
                },
                pruefmarken: {
                  type: 'array',
                  items: {
                    type: 'object',
                    required: ['id', 'am'],
                    properties: {
                      id: TEXT,
                      feld: { enum: ['quantity', 'unitPrice', 'shortText', 'longText', 'unit'] },
                      notiz: TEXT,
                      am: TEXT,
                      erledigt: TEXT,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;
