/**
 * JSON Schema (draft 2020-12) of `lvstudio-baustein/1`, for other offices and
 * tools that write blocks. Documentation of the format: the authority on what
 * is read is `bausteinLesen()`, which also checks what a schema cannot (part
 * order, a check block that would change something). A test keeps this
 * object and `schema/lvstudio-baustein-1.schema.json` equal.
 */
import { positionKinds } from '@lv-studio/lv-model';

const text = { type: 'string', maxLength: 4000 } as const;
const column = { type: 'string', minLength: 1, maxLength: 4000 } as const;
const title = {
  type: 'object',
  additionalProperties: false,
  required: ['nummer', 'name'],
  properties: { nummer: { type: 'string', pattern: '^\\d{1,4}$' }, name: text },
} as const;
const quantity = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      required: ['art', 'spalte'],
      properties: { art: { const: 'spalte' }, spalte: column },
    },
    {
      type: 'object',
      additionalProperties: false,
      required: ['art'],
      properties: { art: { const: 'anzahl' } },
    },
  ],
} as const;
const condition = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      required: ['spalte', 'op', 'wert'],
      properties: {
        spalte: column,
        op: { enum: ['gleich', 'ungleich'] },
        wert: { type: ['string', 'number'] },
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      required: ['spalte', 'op', 'wert'],
      properties: { spalte: column, op: { enum: ['enthaelt', 'enthaeltNicht'] }, wert: column },
    },
    {
      type: 'object',
      additionalProperties: false,
      required: ['spalte', 'op', 'von', 'bis'],
      properties: {
        spalte: column,
        op: { const: 'zwischen' },
        von: { type: ['number', 'null'] },
        bis: { type: ['number', 'null'] },
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      required: ['spalte', 'op'],
      properties: { spalte: column, op: { enum: ['gesetzt', 'fehlt'] } },
    },
  ],
} as const;
const conditions = { type: 'array', items: { $ref: '#/$defs/bedingung' } } as const;

export const BLOCK_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'lvstudio-baustein/1',
  title: 'LV-Studio: eigener Baustein (ohne Programmcode)',
  type: 'object',
  additionalProperties: false,
  required: [
    'format',
    'id',
    'name',
    'beschreibung',
    'autor',
    'version',
    'eingaenge',
    'ausgaenge',
    'teile',
  ],
  properties: {
    format: { const: 'lvstudio-baustein/1' },
    id: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]*(\\.[a-z0-9][a-z0-9-]*)+$' },
    name: { type: 'string', minLength: 1, maxLength: 4000 },
    beschreibung: text,
    autor: text,
    buero: text,
    version: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+$' },
    phase: {
      enum: [
        'grundlagen',
        'produkte',
        'vorlagen',
        'mengen',
        'texte',
        'uebergeordnet',
        'export',
        'leselv',
        'offen',
      ],
    },
    teilen: {
      type: 'object',
      additionalProperties: false,
      required: ['sichtbarkeit'],
      properties: {
        sichtbarkeit: { enum: ['privat', 'team', 'oeffentlich'] },
        lizenz: { enum: ['Apache-2.0', 'CC0-1.0', 'CC-BY-4.0'] },
        schlagworte: {
          type: 'array',
          maxItems: 30,
          items: { type: 'string', minLength: 1, maxLength: 80 },
        },
        gewerke: {
          type: 'array',
          maxItems: 30,
          items: { type: 'string', minLength: 1, maxLength: 80 },
        },
        kontakt: text,
        beispiel: {
          type: 'object',
          additionalProperties: false,
          required: ['datei', 'fiktiv'],
          properties: {
            datei: { type: 'string', minLength: 1, pattern: '^[^/\\\\]+$' },
            fiktiv: { type: 'boolean' },
          },
        },
      },
    },
    eingaenge: {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: { enum: ['list', 'rooms'] },
    },
    ausgaenge: {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: { enum: ['positions', 'list', 'findings'] },
    },
    teile: { type: 'array', items: { $ref: '#/$defs/teil' } },
  },
  $defs: {
    bedingung: condition,
    teil: {
      oneOf: [
        {
          type: 'object',
          additionalProperties: false,
          required: ['art', 'felder'],
          properties: {
            art: { const: 'spalten' },
            andereBehalten: { type: 'boolean' },
            felder: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['feld', 'ueberschriften'],
                properties: {
                  feld: column,
                  ueberschriften: { type: 'array', items: text },
                  pflicht: { type: 'boolean' },
                  einheit: text,
                },
              },
            },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['art', 'bedingungen'],
          properties: {
            art: { const: 'filter' },
            bedingungen: conditions,
            verknuepfung: { enum: ['und', 'oder'] },
            unklarMitnehmen: { type: 'boolean' },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['art', 'regeln'],
          properties: {
            art: { const: 'regeln' },
            regeln: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['wenn', 'dann'],
                properties: {
                  name: text,
                  wenn: conditions,
                  dann: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      titel: title,
                      kurztext: text,
                      langtext: text,
                      einheit: text,
                      menge: quantity,
                      positionsart: { enum: [...positionKinds] },
                      wahlGruppe: text,
                      wahlRolle: { enum: ['grund', 'alternativ'] },
                      mitGp: { type: 'boolean' },
                    },
                  },
                },
              },
            },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['art', 'kurztext', 'langtext'],
          properties: {
            art: { const: 'vorlage' },
            kurztext: text,
            langtext: text,
            titel: title,
            einheit: text,
            menge: quantity,
            kennung: text,
            gegenstand: { enum: ['raum', 'tuer', 'einbau', 'bauteil'] },
            produktNennen: { type: 'array', items: text },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['art', 'spalten'],
          properties: {
            art: { const: 'gruppieren' },
            spalten: { type: 'array', items: text },
            menge: { enum: ['summe', 'anzahl'] },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['art', 'spalte', 'faktor', 'ziel', 'einheit'],
          properties: {
            art: { const: 'faktor' },
            spalte: text,
            ziel: text,
            einheit: text,
            faktor: {
              type: 'object',
              additionalProperties: false,
              required: ['label', 'value', 'unit', 'source', 'confirmed'],
              properties: {
                label: text,
                value: { type: ['number', 'null'] },
                unit: text,
                source: { enum: ['vorbelegt', 'eigene', 'planer'] },
                confirmed: { type: 'boolean' },
                reference: text,
              },
            },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['art', 'pruefungen'],
          properties: {
            art: { const: 'pruefen' },
            pruefungen: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['name', 'wenn', 'text', 'hinweis'],
                properties: {
                  name: text,
                  wenn: { ...conditions, minItems: 1 },
                  text,
                  hinweis: text,
                  schwere: { enum: ['auffaellig', 'hinweis'] },
                },
              },
            },
          },
        },
      ],
    },
  },
} as const;
