/**
 * A JSON-Schema subset: enough to describe a command's inputs, small enough to
 * validate here without a library, and valid JSON Schema (2020-12) as it is —
 * so the same object is the MCP tool `inputSchema` and the Ollama tool
 * `parameters`.
 */
export type JsonSchema =
  | {
      type: 'object';
      description?: string;
      properties: Record<string, JsonSchema>;
      required?: string[];
      additionalProperties?: boolean;
    }
  | {
      type: 'string';
      description?: string;
      enum?: string[];
      minLength?: number;
      maxLength?: number;
      const?: string;
    }
  | { type: 'number' | 'integer'; description?: string; minimum?: number; maximum?: number }
  | { type: 'boolean'; description?: string }
  | { type: 'array'; description?: string; items: JsonSchema; minItems?: number; maxItems?: number }
  | {
      /** A free object (`additionalProperties` of one type), e.g. heading → field. */
      type: 'object';
      description?: string;
      additionalProperties: JsonSchema;
    };

function kindValue(value: unknown): string {
  if (value === null) return 'leer';
  if (Array.isArray(value)) return 'Liste';
  if (typeof value === 'string') return 'Text';
  if (typeof value === 'number') return 'Zahl';
  if (typeof value === 'boolean') return 'Ja/Nein';
  return 'Objekt';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validate a value. Returns German problems, empty when it fits. */
export function checkSchema(schema: JsonSchema, value: unknown, path = 'Eingabe'): string[] {
  switch (schema.type) {
    case 'string': {
      if (typeof value !== 'string') return [`${path}: Text erwartet, ${kindValue(value)} erhalten.`];
      if (schema.const !== undefined && value !== schema.const) {
        return [`${path}: muss „${schema.const}" sein.`];
      }
      if (schema.enum && !schema.enum.includes(value)) {
        return [`${path}: „${value}" ist nicht erlaubt (${schema.enum.join(', ')}).`];
      }
      if (schema.minLength !== undefined && value.trim().length < schema.minLength) {
        return [`${path}: ist leer oder zu kurz.`];
      }
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        return [`${path}: länger als ${schema.maxLength} Zeichen.`];
      }
      return [];
    }
    case 'number':
    case 'integer': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return [`${path}: Zahl erwartet, ${kindValue(value)} erhalten.`];
      }
      if (schema.type === 'integer' && !Number.isInteger(value)) {
        return [`${path}: ganze Zahl erwartet.`];
      }
      if (schema.minimum !== undefined && value < schema.minimum) {
        return [`${path}: kleiner als ${schema.minimum}.`];
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        return [`${path}: größer als ${schema.maximum}.`];
      }
      return [];
    }
    case 'boolean':
      return typeof value === 'boolean' ? [] : [`${path}: Ja/Nein erwartet, ${kindValue(value)} erhalten.`];
    case 'array': {
      if (!Array.isArray(value)) return [`${path}: Liste erwartet, ${kindValue(value)} erhalten.`];
      const out: string[] = [];
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        out.push(`${path}: mindestens ${schema.minItems} Einträge nötig.`);
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        out.push(`${path}: höchstens ${schema.maxItems} Einträge.`);
      }
      value.forEach((w, i) => {
        out.push(...checkSchema(schema.items, w, `${path}[${i + 1}]`));
      });
      return out;
    }
    case 'object': {
      if (!isObject(value)) return [`${path}: Objekt erwartet, ${kindValue(value)} erhalten.`];
      const out: string[] = [];
      if ('properties' in schema) {
        for (const key of schema.required ?? []) {
          if (value[key] === undefined) out.push(`${path}.${key}: fehlt.`);
        }
        for (const [key, w] of Object.entries(value)) {
          const below = schema.properties[key];
          if (!below) {
            if (schema.additionalProperties === false)
              out.push(`${path}.${key}: unbekanntes Feld.`);
            continue;
          }
          if (w === undefined) continue;
          out.push(...checkSchema(below, w, `${path}.${key}`));
        }
        return out;
      }
      for (const [key, w] of Object.entries(value)) {
        out.push(...checkSchema(schema.additionalProperties, w, `${path}.${key}`));
      }
      return out;
    }
  }
}

/* ------------------------------------------------------------ builders, to keep commands short */

export const s = {
  text: (
    description: string,
    extra: { minLength?: number; maxLength?: number } = {},
  ): JsonSchema => ({
    type: 'string',
    description,
    ...extra,
  }),
  wahl: (description: string, values: string[]): JsonSchema => ({
    type: 'string',
    description,
    enum: values,
  }),
  zahl: (description: string, extra: { minimum?: number } = {}): JsonSchema => ({
    type: 'number',
    description,
    ...extra,
  }),
  ganz: (description: string, extra: { minimum?: number; maximum?: number } = {}): JsonSchema => ({
    type: 'integer',
    description,
    ...extra,
  }),
  janein: (description: string): JsonSchema => ({ type: 'boolean', description }),
  liste: (description: string, items: JsonSchema, minItems?: number): JsonSchema => ({
    type: 'array',
    description,
    items,
    ...(minItems !== undefined ? { minItems } : {}),
  }),
  objekt: (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  }),
  karte: (description: string, values: JsonSchema): JsonSchema => ({
    type: 'object',
    description,
    additionalProperties: values,
  }),
};

/** The optional Spur of every command that works on one LV (0039: a stack has one LV per Spur). */
export const TRACK: JsonSchema = {
  type: 'string',
  description: 'Workflow-Id, z. B. „bodenbelag/mengen"; leer = der offene Workflow',
};
