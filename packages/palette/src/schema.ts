/**
 * JSON Schema (draft 2020-12) of `lvstudio-palette/1`, for other offices and tools that write
 * palettes. Documentation of the format: the authority on what is read is `paletteLesen()`, which
 * also checks what a schema cannot (every wire's two ends exist, a carried own block reads as
 * `lvstudio-baustein/1`, whose own schema is `packages/eigene-bausteine/schema`). A test keeps this
 * object and `schema/lvstudio-palette-1.schema.json` equal.
 */
import { PHASE_KEYS } from '@lv-studio/stapel';
import { WORKFLOW_KIND_IDS } from '@lv-studio/workflow';

const text = { type: 'string', maxLength: 4000 } as const;
const name = { type: 'string', minLength: 1, maxLength: 4000 } as const;

/** The kinds of workflow a phase can hold (`PhaseKey`); the JSON file is kept equal by a test. */
const PHASE_KINDS = PHASE_KEYS;

export const PALETTE_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'lvstudio-palette/1',
  title: 'LV-Studio: Palette (eigene Workflows und Phasen)',
  type: 'object',
  additionalProperties: false,
  required: ['format', 'eintraege'],
  properties: {
    format: { const: 'lvstudio-palette/1' },
    eintraege: { type: 'array', items: { $ref: '#/$defs/eintrag' } },
  },
  $defs: {
    eintrag: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'name', 'art', 'datum', 'inhalt'],
      properties: {
        id: name,
        name,
        art: { enum: ['workflow', 'phase'] },
        beschreibung: text,
        datum: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}' },
        inhalt: { oneOf: [{ $ref: '#/$defs/workflowInhalt' }, { $ref: '#/$defs/phasenInhalt' }] },
        bausteine: {
          description: 'Die eigenen Bausteine, die der Inhalt nutzt, je im Format lvstudio-baustein/1.',
          type: 'array',
          items: {
            type: 'object',
            required: ['format', 'id', 'version'],
            properties: { format: { const: 'lvstudio-baustein/1' } },
          },
        },
      },
    },
    workflowInhalt: {
      type: 'object',
      additionalProperties: false,
      required: ['workflow'],
      properties: {
        workflow: { $ref: '#/$defs/workflow' },
        kind: {
          description: 'Die Art des Workflow-Knotens, aus dem der Workflow stammt; eingesetzt wird er wieder ein Knoten dieser Art. Fehlt sie, wird er ein Knoten ohne Art.',
          enum: WORKFLOW_KIND_IDS,
        },
        revision: {
          description: 'Die Vorlagen-Fassung dieses Knotens (nur mit „kind“, fehlt = 1); beim Lesen bekommt er, was die Vorlage seither dazubekam.',
          type: 'integer',
          minimum: 1,
        },
      },
    },
    phasenInhalt: {
      type: 'object',
      additionalProperties: false,
      required: ['phase', 'workflows'],
      properties: {
        phase: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'name'],
          properties: { id: name, name },
        },
        workflows: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['art', 'name', 'workflow'],
            properties: {
              art: { enum: PHASE_KINDS },
              name,
              workflow: { $ref: '#/$defs/workflow' },
            },
          },
        },
      },
    },
    workflow: {
      type: 'object',
      required: ['blocks', 'connections'],
      properties: {
        id: text,
        name: text,
        blocks: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'definition'],
            properties: {
              id: name,
              definition: name,
              label: text,
              config: {
                description: 'Einstellungen des Bausteins; ein Workflow-Knoten trägt hier unter „workflow“ seinen inneren Workflow, Eingang und Ausgang (IN und OUT) unter „plugs“ ihre Stecker ({ kind?, name?, renamed? }). Ältere Dateien mit „kinds“ (oder „arten“) werden beim Lesen zu Steckern gehoben, nur für verkabelte Arten. Einstellungen, die auf Positionen eines LV zeigen (z. B. „main“, „assignments“), werden nicht geschrieben und beim Lesen weggelassen.',
                type: 'object',
              },
              lockedSettings: {
                description: 'Im Baukasten gesperrte Einstellungen: im Fenster „Eigenschaften“ nur lesbar (name, files, resultFormats, refresh).',
                type: 'array',
                items: { type: 'string' },
              },
            },
          },
        },
        connections: {
          type: 'array',
          items: {
            type: 'object',
            required: ['from', 'to'],
            properties: { from: name, to: name, fromPort: text, toPort: text },
          },
        },
        positions: {
          type: 'object',
          additionalProperties: {
            type: 'object',
            required: ['x', 'y'],
            properties: { x: { type: 'number' }, y: { type: 'number' } },
          },
        },
      },
    },
  },
} as const;
