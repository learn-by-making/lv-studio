import type { JsonSchema } from './interface.js';

/**
 * Validate a value against the JSON-Schema subset commands use. Returns the
 * problems in German, empty when the value fits. Deliberately small: no `$ref`
 * (never dereferenced, MCP basic §JSON Schema), no composition keywords.
 */
export function checkAgainstSchema(value: unknown, schema: JsonSchema, place = 'Eingabe'): string[] {
  const error: string[] = [];
  if (schema.type && !fitsType(value, schema.type)) {
    error.push(`${place}: ${typeName(schema.type)} erwartet, ${describeTool(value)} erhalten`);
    return error;
  }
  if (schema.enum && !schema.enum.includes(value as string | number)) {
    error.push(`${place}: einer von ${schema.enum.join(', ')} erwartet`);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength)
      error.push(`${place}: mindestens ${schema.minLength} Zeichen erwartet`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength)
      error.push(`${place}: höchstens ${schema.maxLength} Zeichen erlaubt (${value.length})`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum)
      error.push(`${place}: mindestens ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum)
      error.push(`${place}: höchstens ${schema.maximum}`);
  }
  if (Array.isArray(value) && schema.items) {
    value.forEach((x, i) => {
      error.push(...checkAgainstSchema(x, schema.items as JsonSchema, `${place}[${i}]`));
    });
  }
  if (schema.type === 'object' && typeof value === 'object' && value !== null) {
    const obj = value as Record<string, unknown>;
    for (const name of schema.required ?? []) {
      if (obj[name] === undefined) error.push(`${place}.${name}: fehlt`);
    }
    for (const [name, x] of Object.entries(obj)) {
      const part = schema.properties?.[name];
      if (part) error.push(...checkAgainstSchema(x, part, `${place}.${name}`));
      else if (schema.additionalProperties === false)
        error.push(`${place}.${name}: unbekanntes Feld`);
    }
  }
  return error;
}

function fitsType(value: unknown, type: NonNullable<JsonSchema['type']>): boolean {
  switch (type) {
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'array':
      return Array.isArray(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    default:
      return typeof value === type;
  }
}

function typeName(type: NonNullable<JsonSchema['type']>): string {
  return {
    object: 'Objekt',
    array: 'Liste',
    integer: 'ganze Zahl',
    number: 'Zahl',
    string: 'Text',
    boolean: 'ja/nein',
  }[type];
}

function describeTool(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'Liste';
  return typeof value;
}
