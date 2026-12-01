/**
 * A narrow reader for IFC's STEP physical file format (ISO 10303-21, `.ifc`).
 *
 * Scope, deliberately small: it splits the DATA section into entities and parses
 * their attribute lists. It does NOT evaluate geometry, placements, units or
 * inverse relationships, which is why it stays dependency-free and runs in a
 * worker without WebAssembly. Everything this module needs about a room —
 * number, name, storey, areas, perimeters, heights, finishes — lives in
 * attributes, quantities and property sets, not in geometry.
 *
 * What that costs is written down in `docs/bim-spike.md`: a model whose rooms
 * carry no base quantities cannot be measured from here, and deriving the
 * missing values from the solids would need a real IFC engine (web-ifc or
 * IfcOpenShell). That decision is still open.
 */

/** A parsed attribute value. Nested lists stay nested. */
export type SpfValue =
  | { kind: 'ref'; id: number }
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'enum'; value: string }
  | { kind: 'null' }
  | { kind: 'derived' }
  | { kind: 'list'; items: SpfValue[] }
  /** A typed value such as `IFCLABEL('Teppich')` or `IFCBOOLEAN(.T.)`. */
  | { kind: 'typed'; type: string; items: SpfValue[] };

export interface SpfEntity {
  id: number;
  type: string;
  attributes: SpfValue[];
}

export class SpfParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpfParseError';
  }
}

/** Decode a STEP string literal: `''` is a quote, `\X2\00E4\X0\` is a character. */
function decodeString(raw: string): string {
  const unquoted = raw.replace(/''/g, "'");
  return unquoted
    .replace(/\\X2\\([0-9A-Fa-f]{4,})\\X0\\/g, (_, hex: string) =>
      (hex.match(/.{4}/g) ?? [])
        .map((unit) => String.fromCharCode(Number.parseInt(unit, 16)))
        .join(''),
    )
    .replace(/\\X\\([0-9A-Fa-f]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/\\S\\(.)/g, (_, char: string) => String.fromCharCode(char.charCodeAt(0) + 128));
}

/**
 * Split a file into statements on semicolons that are not inside a string.
 * A single entity may span many lines, so line-based splitting does not work.
 */
function statements(text: string): string[] {
  const out: string[] = [];
  let current = '';
  let inString = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] as string;
    if (inString) {
      current += char;
      if (char === "'") {
        if (text[i + 1] === "'") {
          current += "'";
          i += 1;
        } else {
          inString = false;
        }
      }
      continue;
    }
    if (char === "'") {
      inString = true;
      current += char;
      continue;
    }
    // A block comment may stand between any two tokens, and exporters use it
    // for their own notes. It carries no `;`, so without this the entity after
    // it is swallowed into an unparsable statement and silently lost.
    if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (char === ';') {
      out.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim() !== '') out.push(current.trim());
  return out;
}

/** Parse one attribute list, i.e. the text between the outermost parentheses. */
function parseAttributes(text: string): SpfValue[] {
  const values: SpfValue[] = [];
  let i = 0;

  function skipSpace(): void {
    while (i < text.length && /\s/.test(text[i] as string)) i += 1;
  }

  function parseValue(): SpfValue {
    skipSpace();
    const char = text[i];

    if (char === undefined) return { kind: 'null' };

    if (char === '$') {
      i += 1;
      return { kind: 'null' };
    }
    if (char === '*') {
      i += 1;
      return { kind: 'derived' };
    }
    if (char === '#') {
      i += 1;
      const start = i;
      while (i < text.length && /\d/.test(text[i] as string)) i += 1;
      return { kind: 'ref', id: Number.parseInt(text.slice(start, i), 10) };
    }
    if (char === "'") {
      i += 1;
      const start = i;
      while (i < text.length) {
        if (text[i] === "'") {
          if (text[i + 1] === "'") {
            i += 2;
            continue;
          }
          break;
        }
        i += 1;
      }
      const raw = text.slice(start, i);
      i += 1; // closing quote
      return { kind: 'string', value: decodeString(raw) };
    }
    if (char === '.') {
      i += 1;
      const start = i;
      while (i < text.length && text[i] !== '.') i += 1;
      const value = text.slice(start, i);
      i += 1;
      return { kind: 'enum', value };
    }
    if (char === '(') {
      i += 1;
      const items = parseList(')');
      return { kind: 'list', items };
    }
    if (/[A-Za-z_]/.test(char)) {
      const start = i;
      while (i < text.length && /[A-Za-z0-9_]/.test(text[i] as string)) i += 1;
      const type = text.slice(start, i);
      skipSpace();
      if (text[i] === '(') {
        i += 1;
        const items = parseList(')');
        return { kind: 'typed', type: type.toUpperCase(), items };
      }
      // A bare keyword is not valid STEP; treat it as an enum rather than throw.
      return { kind: 'enum', value: type };
    }
    if (/[\d+\-.]/.test(char)) {
      const start = i;
      i += 1;
      while (i < text.length && /[\dEe+\-.]/.test(text[i] as string)) i += 1;
      const value = Number.parseFloat(text.slice(start, i));
      if (Number.isNaN(value))
        throw new SpfParseError(`Zahl nicht lesbar: ${text.slice(start, i)}`);
      return { kind: 'number', value };
    }

    throw new SpfParseError(`Unerwartetes Zeichen „${char}“ in: ${text.slice(0, 80)}`);
  }

  function parseList(closing: string): SpfValue[] {
    const items: SpfValue[] = [];
    skipSpace();
    if (text[i] === closing) {
      i += 1;
      return items;
    }
    for (;;) {
      items.push(parseValue());
      skipSpace();
      if (text[i] === ',') {
        i += 1;
        continue;
      }
      if (text[i] === closing) {
        i += 1;
        return items;
      }
      if (i >= text.length) return items;
      throw new SpfParseError(`Unerwartetes Zeichen „${text[i]}“ in Liste`);
    }
  }

  while (i < text.length) {
    values.push(parseValue());
    skipSpace();
    if (text[i] === ',') {
      i += 1;
      continue;
    }
    break;
  }

  return values;
}

export interface SpfModel {
  /** Entities by id. */
  entities: Map<number, SpfEntity>;
  /** Ids grouped by entity type, upper case, e.g. `IFCSPACE`. */
  byType: Map<string, number[]>;
  /** The IFC schema named in the header, e.g. `IFC4`. */
  schema: string;
}

const ENTITY = /^#(\d+)\s*=\s*([A-Za-z0-9_]+)\s*\(([\s\S]*)\)$/;

export function parseSpf(text: string): SpfModel {
  if (!text.includes('ISO-10303-21')) {
    throw new SpfParseError('Keine IFC-Datei: der Kopf ISO-10303-21 fehlt.');
  }

  const schema = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/.exec(text)?.[1] ?? 'unbekannt';
  const dataStart = text.indexOf('DATA;');
  if (dataStart < 0) throw new SpfParseError('Keine IFC-Datei: der Abschnitt DATA fehlt.');
  const body = text.slice(dataStart + 'DATA;'.length);

  const entities = new Map<number, SpfEntity>();
  const byType = new Map<string, number[]>();

  for (const statement of statements(body)) {
    if (statement === '' || statement === 'ENDSEC' || statement.startsWith('END-ISO')) continue;
    const match = ENTITY.exec(statement);
    if (!match) continue; // comments, multi-instance records and anything else we do not read
    const id = Number.parseInt(match[1] as string, 10);
    const type = (match[2] as string).toUpperCase();
    const entity: SpfEntity = { id, type, attributes: parseAttributes(match[3] as string) };
    entities.set(id, entity);
    const list = byType.get(type);
    if (list) list.push(id);
    else byType.set(type, [id]);
  }

  if (entities.size === 0) throw new SpfParseError('Die Datei enthält keine IFC-Objekte.');
  return { entities, byType, schema };
}

/* ---------- small accessors, so callers do not poke at the union ---------- */

export function str(value: SpfValue | undefined): string {
  if (!value) return '';
  if (value.kind === 'string') return value.value;
  if (value.kind === 'enum') return value.value;
  if (value.kind === 'number') return String(value.value);
  if (value.kind === 'typed') return str(value.items[0]);
  return '';
}

export function num(value: SpfValue | undefined): number | null {
  if (!value) return null;
  if (value.kind === 'number') return value.value;
  if (value.kind === 'typed') return num(value.items[0]);
  if (value.kind === 'string') {
    const parsed = Number.parseFloat(value.value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

export function refs(value: SpfValue | undefined): number[] {
  if (!value) return [];
  if (value.kind === 'ref') return [value.id];
  if (value.kind === 'list') return value.items.flatMap(refs);
  return [];
}

export function entitiesOfType(model: SpfModel, type: string): SpfEntity[] {
  return (model.byType.get(type.toUpperCase()) ?? [])
    .map((id) => model.entities.get(id))
    .filter((entity): entity is SpfEntity => entity !== undefined);
}
