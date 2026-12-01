/**
 * JSON-RPC 2.0 framing for the MCP stdio transport: one message per line,
 * newline-delimited, no embedded newlines (`JSON.stringify` never emits a raw
 * newline, so serialising is enough).
 */

export type Id = string | number;

export interface Query {
  jsonrpc: '2.0';
  id: Id;
  method: string;
  params?: Record<string, unknown>;
}

export interface Notification {
  jsonrpc: '2.0';
  method: string;
  params?: Record<string, unknown>;
}

export interface HelperError {
  code: number;
  message: string;
  data?: unknown;
}

export type Answer =
  | { jsonrpc: '2.0'; id: Id; result: Record<string, unknown> }
  | { jsonrpc: '2.0'; id: Id | null; error: HelperError };

/** Standard JSON-RPC codes plus the MCP ones this helper uses. */
export const CODE = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  /** 2025-11-25 and earlier only: resource not found. Not emitted on modern requests. */
  RESOURCE_NOT_FOUND_LEGACY: -32002,
  /** 2026-07-28: UnsupportedProtocolVersion. */
  UNSUPPORTED_PROTOCOL_VERSION: -32022,
} as const;

export function errorAnswer(
  id: Id | null,
  code: number,
  message: string,
  data?: unknown,
): Answer {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } };
}

export function resultAnswer(id: Id, result: Record<string, unknown>): Answer {
  return { jsonrpc: '2.0', id, result };
}

export function serialise(message2: Answer | Notification): string {
  return `${JSON.stringify(message2)}\n`;
}

/**
 * Splits a byte stream (already decoded as UTF-8) into lines. Keeps a partial
 * last line until its newline arrives; tolerates `\r\n`; skips blank lines.
 */
export class RowsBuffer {
  private rest = '';

  nimm(chunk: string): string[] {
    this.rest += chunk;
    const pieces = this.rest.split('\n');
    this.rest = pieces.pop() ?? '';
    return pieces.map((z) => z.replace(/\r$/, '')).filter((z) => z.trim() !== '');
  }

  /** What is left at end of input (a last line without newline). */
  ende(): string[] {
    const r = this.rest.replace(/\r$/, '');
    this.rest = '';
    return r.trim() ? [r] : [];
  }
}

export type Input =
  | { art: 'anfrage'; nachricht: Query }
  | { art: 'benachrichtigung'; nachricht: Notification }
  | { art: 'antwort' }
  | { art: 'fehler'; antwort: Answer };

/** Classify one line. Malformed input becomes the error response it deserves. */
export function readOne(line: string): Input {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return {
      art: 'fehler',
      antwort: errorAnswer(null, CODE.PARSE_ERROR, 'Parse error: kein gültiges JSON'),
    };
  }
  if (Array.isArray(raw)) {
    // JSON-RPC batches were removed from MCP in 2025-06-18.
    return {
      art: 'fehler',
      antwort: errorAnswer(
        null,
        CODE.INVALID_REQUEST,
        'Invalid Request: Batches werden nicht unterstützt',
      ),
    };
  }
  if (typeof raw !== 'object' || raw === null) {
    return { art: 'fehler', antwort: errorAnswer(null, CODE.INVALID_REQUEST, 'Invalid Request') };
  }
  const m = raw as Record<string, unknown>;
  const idOk = typeof m.id === 'string' || (typeof m.id === 'number' && Number.isInteger(m.id));
  const id = idOk ? (m.id as Id) : null;
  if (m.jsonrpc !== '2.0') {
    return {
      art: 'fehler',
      antwort: errorAnswer(id, CODE.INVALID_REQUEST, 'Invalid Request: jsonrpc muss "2.0" sein'),
    };
  }
  if (typeof m.method !== 'string') {
    if ('result' in m || 'error' in m) return { art: 'antwort' };
    return {
      art: 'fehler',
      antwort: errorAnswer(id, CODE.INVALID_REQUEST, 'Invalid Request: method fehlt'),
    };
  }
  if (
    m.params !== undefined &&
    (typeof m.params !== 'object' || m.params === null || Array.isArray(m.params))
  ) {
    if (!('id' in m)) return { art: 'antwort' }; // a malformed notification gets no answer
    return {
      art: 'fehler',
      antwort: errorAnswer(
        id,
        CODE.INVALID_PARAMS,
        'Invalid params: params muss ein Objekt sein',
      ),
    };
  }
  if (!('id' in m)) {
    return { art: 'benachrichtigung', nachricht: m as unknown as Notification };
  }
  if (!idOk) {
    // MCP: the id MUST be a string or integer, never null.
    return {
      art: 'fehler',
      antwort: errorAnswer(
        null,
        CODE.INVALID_REQUEST,
        'Invalid Request: id muss Text oder ganze Zahl sein',
      ),
    };
  }
  return { art: 'anfrage', nachricht: m as unknown as Query };
}
