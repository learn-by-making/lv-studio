/**
 * The MCP server, transport-agnostic: one line in, zero or one line out.
 *
 * Dual-era (decision 0039):
 * - **modern, 2026-07-28** — every request carries `_meta` with
 *   `io.modelcontextprotocol/protocolVersion` and `…/clientCapabilities`; no
 *   handshake; `server/discover`; results carry `resultType: "complete"` and
 *   `_meta["io.modelcontextprotocol/serverInfo"]`.
 * - **legacy, 2025-11-25 (and 2025-06-18, 2025-03-26, 2024-11-05)** —
 *   `initialize` → `notifications/initialized`, then requests without `_meta`.
 *
 * Only commands the guard rails allow for `claude-mcp` and whose class is
 * `lesen` or `vorschlagen` become tools; everything else is an unknown tool.
 */

import type { ProjectStack } from '@lv-studio/stapel';
import type { ProtocolEntry } from './files.js';
import {
  type Query,
  type Answer,
  CODE,
  resultAnswer,
  errorAnswer,
  readOne,
  serialise,
} from './jsonrpc.js';
import { lvText, openItemsText, summaryText } from './project-view.js';
import type { Command, CommandRegistry, CommandProposal } from './interface.js';

export const MODERN_VERSIONS = ['2026-07-28'] as const;
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;
export const ALL_VERSIONS: readonly string[] = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];

export const SERVER_INFO = { name: 'lv-studio-mcp', title: 'LV-Studio', version: '0.1.0' } as const;

const CALLERS = 'claude-mcp';
const ALLOWED_CLASSES = new Set(['lesen', 'vorschlagen']);

const META = {
  version: 'io.modelcontextprotocol/protocolVersion',
  faehigkeiten: 'io.modelcontextprotocol/clientCapabilities',
  serverInfo: 'io.modelcontextprotocol/serverInfo',
} as const;

export const INSTRUCTIONS =
  'LV-Studio-Projekt, nur lesbar. Werkzeuge lesen das LV, Workflows und offene Punkte. ' +
  'Werkzeuge mit „vorschlagen" ändern das Projekt nicht: jeder Vorschlag landet als unbestätigter ' +
  '„KI-Vorschlag" in einer eigenen Vorschlagsdatei und wird vom Planer in LV-Studio bestätigt oder verworfen. ' +
  'Mengen, Preise, Freigaben und Export sind nicht möglich. Vor neuen Vorschlägen „vorschlaege.liste" lesen, um Doppeltes zu vermeiden.';

export type ProjectState = { ok: true; stapel: ProjectStack } | { ok: false; grund: string };

export interface ServerEnvironment {
  registry: CommandRegistry;
  projekt: () => ProjectState;
  /** Proposals already written. May throw when the file is foreign or broken. */
  vorschlaege: () => CommandProposal[];
  /**
   * Append to the proposal file (atomically). Returns the proposals that were
   * really new — an identical proposal (same id) is not written twice. May throw.
   */
  speichere: (newOnes: CommandProposal[], stack: ProjectStack) => CommandProposal[];
  protokoll: (e: ProtocolEntry) => void;
  jetzt: () => string;
}

interface Resource {
  uri: string;
  name: string;
  title: string;
  description: string;
  mimeType: string;
  lies: (u: ServerEnvironment) => string;
}

function fromProject(u: ServerEnvironment, f: (s: ProjectStack) => string): string {
  const p = u.projekt();
  return p.ok ? f(p.stapel) : `Projektdatei nicht lesbar: ${p.grund}`;
}

export const RESOURCES: readonly Resource[] = [
  {
    uri: 'lvstudio://projekt/zusammenfassung',
    name: 'zusammenfassung',
    title: 'Projektübersicht',
    description: 'Name, Gewerke, Workflows mit offenen Bausteinen, Zahl der offenen Punkte.',
    mimeType: 'text/markdown',
    lies: (u) => fromProject(u, summaryText),
  },
  {
    uri: 'lvstudio://projekt/lv',
    name: 'lv',
    title: 'LV als Text',
    description: 'Alle Positionen mit Titel, OZ, Kurztext, Menge, Einheit, EP und Langtext.',
    mimeType: 'text/markdown',
    lies: (u) => fromProject(u, (s) => lvText(s)),
  },
  {
    uri: 'lvstudio://projekt/offene-punkte',
    name: 'offene-punkte',
    title: 'Offene Punkte',
    description: 'Fragen, Notizen und Konflikte, die noch offen sind.',
    mimeType: 'text/markdown',
    lies: (u) => fromProject(u, openItemsText),
  },
  {
    uri: 'lvstudio://projekt/vorschlaege',
    name: 'vorschlaege',
    title: 'Vorschläge',
    description:
      'Die Vorschlagsdatei (lvstudio-vorschlaege/1) mit allen bisherigen KI-Vorschlägen.',
    mimeType: 'application/json',
    lies: (u) => JSON.stringify(u.vorschlaege(), null, 2),
  },
];

/** MCP tool name from a command id: only A–Z a–z 0–9 _ - . are allowed. */
export function toolName(commandId: string): string {
  return commandId.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 128);
}

/**
 * The helper's own lock, independent of the registry's guard rail: only
 * reading and proposing commands, never one marked `verboten`, and a
 * proposing command only as `nur-vorschlag`.
 */
function allowed(b: Command): boolean {
  if (!ALLOWED_CLASSES.has(b.klasse) || b.ki === 'verboten') return false;
  return b.klasse === 'lesen' ? b.ki === 'erlaubt' : b.ki === 'nur-vorschlag';
}

export class McpServer {
  private legacyVersion: string | null = null;
  private readonly u: ServerEnvironment;

  constructor(u: ServerEnvironment) {
    this.u = u;
  }

  /** The commands exposed as tools — guard rails of the registry plus this helper's own class filter. */
  werkzeuge(): Command[] {
    return this.u.registry.erlaubteBefehle(CALLERS).filter(allowed);
  }

  /** Process one line; returns the line to write (with newline) or null. */
  async verarbeiteZeile(line: string): Promise<string | null> {
    const answer = await this.verarbeite(line);
    return answer ? serialise(answer) : null;
  }

  async verarbeite(line: string): Promise<Answer | null> {
    const e = readOne(line);
    if (e.art === 'fehler') return e.antwort;
    if (e.art === 'antwort') return null;
    if (e.art === 'benachrichtigung') {
      // notifications/initialized, notifications/cancelled, …: nothing to answer.
      return null;
    }
    const a = e.nachricht;
    let answer: Answer;
    try {
      answer = await this.anfrage(a);
    } catch (err) {
      answer = errorAnswer(
        a.id,
        CODE.INTERNAL_ERROR,
        `Interner Fehler: ${(err as Error).message}`,
      );
    }
    if (a.method !== 'tools/call') {
      this.u.protokoll({
        am: this.u.jetzt(),
        methode: a.method,
        ergebnis: 'error' in answer ? 'fehler' : 'ok',
        ...('error' in answer ? { grund: answer.error.message } : {}),
      });
    }
    return answer;
  }

  private async anfrage(a: Query): Promise<Answer> {
    const params = a.params ?? {};
    const meta = params._meta as Record<string, unknown> | undefined;
    const modernVersion = meta?.[META.version];

    if (a.method === 'initialize') return this.initialize(a);

    let modern = false;
    if (modernVersion !== undefined) {
      if (typeof modernVersion !== 'string')
        return errorAnswer(
          a.id,
          CODE.INVALID_PARAMS,
          `Invalid params: ${META.version} muss Text sein`,
        );
      if (!(MODERN_VERSIONS as readonly string[]).includes(modernVersion)) {
        return errorAnswer(
          a.id,
          CODE.UNSUPPORTED_PROTOCOL_VERSION,
          'Unsupported protocol version',
          {
            supported: ALL_VERSIONS,
            requested: modernVersion,
          },
        );
      }
      const f = meta?.[META.faehigkeiten];
      if (typeof f !== 'object' || f === null || Array.isArray(f))
        return errorAnswer(
          a.id,
          CODE.INVALID_PARAMS,
          `Invalid params: ${META.faehigkeiten} fehlt`,
        );
      modern = true;
    } else if (a.method === 'server/discover') {
      return errorAnswer(a.id, CODE.INVALID_PARAMS, `Invalid params: ${META.version} fehlt`);
    } else if (a.method !== 'ping' && this.legacyVersion === null) {
      return errorAnswer(
        a.id,
        CODE.INVALID_REQUEST,
        `Nicht initialisiert: zuerst initialize senden oder _meta["${META.version}"] angeben. Unterstützte Versionen: ${ALL_VERSIONS.join(', ')}`,
      );
    }

    const isDone = (result: Record<string, unknown>): Answer =>
      resultAnswer(
        a.id,
        modern
          ? { resultType: 'complete', ...result, _meta: { [META.serverInfo]: SERVER_INFO } }
          : result,
      );

    switch (a.method) {
      case 'ping':
        return isDone({});
      case 'server/discover':
        return isDone({
          supportedVersions: ALL_VERSIONS,
          capabilities: this.faehigkeiten(),
          instructions: INSTRUCTIONS,
        });
      case 'tools/list':
        return isDone({ tools: this.werkzeuge().map(toolDescription) });
      case 'tools/call':
        return this.werkzeugAufruf(a, params, isDone);
      case 'resources/list':
        return isDone({
          resources: RESOURCES.map(({ uri, name, title, description, mimeType }) => ({
            uri,
            name,
            title,
            description,
            mimeType,
          })),
        });
      case 'resources/templates/list':
        return isDone({ resourceTemplates: [] });
      case 'resources/read': {
        const uri = params.uri;
        if (typeof uri !== 'string')
          return errorAnswer(a.id, CODE.INVALID_PARAMS, 'Invalid params: uri fehlt');
        const r = RESOURCES.find((x) => x.uri === uri);
        if (!r) {
          return errorAnswer(
            a.id,
            modern ? CODE.INVALID_PARAMS : CODE.RESOURCE_NOT_FOUND_LEGACY,
            'Resource not found',
            {
              uri,
            },
          );
        }
        return isDone({ contents: [{ uri: r.uri, mimeType: r.mimeType, text: r.lies(this.u) }] });
      }
      default:
        return errorAnswer(a.id, CODE.METHOD_NOT_FOUND, `Method not found: ${a.method}`);
    }
  }

  private faehigkeiten(): Record<string, unknown> {
    return { tools: { listChanged: false }, resources: { listChanged: false, subscribe: false } };
  }

  private initialize(a: Query): Answer {
    const wished = a.params?.protocolVersion;
    if (typeof wished !== 'string')
      return errorAnswer(a.id, CODE.INVALID_PARAMS, 'Invalid params: protocolVersion fehlt');
    // Legacy negotiation: echo a supported version, otherwise offer the latest legacy one.
    const version = (LEGACY_VERSIONS as readonly string[]).includes(wished)
      ? wished
      : LEGACY_VERSIONS[0];
    this.legacyVersion = version;
    return resultAnswer(a.id, {
      protocolVersion: version,
      capabilities: this.faehigkeiten(),
      serverInfo: SERVER_INFO,
      instructions: INSTRUCTIONS,
    });
  }

  private async werkzeugAufruf(
    a: Query,
    params: Record<string, unknown>,
    isDone: (r: Record<string, unknown>) => Answer,
  ): Promise<Answer> {
    const name = params.name;
    const args = params.arguments ?? {};
    const log = (e: Omit<ProtocolEntry, 'am' | 'methode'>) =>
      this.u.protokoll({ am: this.u.jetzt(), methode: 'tools/call', ...e });

    if (typeof name !== 'string') {
      log({ ergebnis: 'abgelehnt', grund: 'name fehlt' });
      return errorAnswer(a.id, CODE.INVALID_PARAMS, 'Invalid params: name fehlt');
    }
    if (typeof args !== 'object' || args === null || Array.isArray(args)) {
      log({ werkzeug: name, ergebnis: 'abgelehnt', grund: 'arguments ist kein Objekt' });
      return errorAnswer(
        a.id,
        CODE.INVALID_PARAMS,
        'Invalid params: arguments muss ein Objekt sein',
      );
    }
    const command = this.werkzeuge().find((b) => toolName(b.id) === name);
    if (!command) {
      log({
        werkzeug: name,
        argumente: args,
        ergebnis: 'abgelehnt',
        grund: 'nicht in der Werkzeugliste',
      });
      return errorAnswer(a.id, CODE.INVALID_PARAMS, `Unknown tool: ${name}`);
    }

    const toolError = (reason: string, outcome: 'fehler' | 'abgelehnt' = 'fehler'): Answer => {
      log({ werkzeug: name, argumente: args, ergebnis: outcome, grund: reason });
      return isDone({ content: [{ type: 'text', text: reason }], isError: true });
    };

    const project = this.u.projekt();
    if (!project.ok) return toolError(`Projektdatei nicht lesbar: ${project.grund}`);
    let existing: CommandProposal[];
    try {
      existing = this.u.vorschlaege();
    } catch (err) {
      return toolError((err as Error).message);
    }

    const partResult = await this.u.registry.fuehreAus(command.id, args as Record<string, unknown>, {
      stapel: project.stapel,
      vorschlaege: existing,
      aufrufer: CALLERS,
      jetzt: this.u.jetzt(),
      modell: '',
    });
    if (!partResult.ok) return toolError(partResult.grund);

    const newOnes = partResult.vorschlaege ?? [];
    let written: CommandProposal[] = [];
    if (newOnes.length > 0) {
      if (command.klasse !== 'vorschlagen')
        return toolError('Nur Vorschlagsbefehle dürfen Vorschläge erzeugen.', 'abgelehnt');
      try {
        written = this.u.speichere(newOnes, project.stapel);
      } catch (err) {
        return toolError(`Vorschlag nicht gespeichert: ${(err as Error).message}`);
      }
    }
    const duplicate = newOnes.length - written.length;
    const text = duplicate
      ? `${partResult.text}
(${duplicate === 1 ? 'Dieser Vorschlag stand' : `${duplicate} Vorschläge standen`} schon in der Vorschlagsdatei und ${duplicate === 1 ? 'wurde' : 'wurden'} nicht doppelt geschrieben.)`
      : partResult.text;
    log({
      werkzeug: name,
      argumente: args,
      ergebnis: 'ok',
      ...(written.length ? { vorschlaege: written.map((v) => v.id) } : {}),
    });
    const data =
      typeof partResult.daten === 'object' && partResult.daten !== null && !Array.isArray(partResult.daten)
        ? partResult.daten
        : undefined;
    return isDone({
      content: [{ type: 'text', text }],
      ...(data ? { structuredContent: data } : {}),
      isError: false,
    });
  }
}

function toolDescription(b: Command): Record<string, unknown> {
  const read = b.klasse === 'lesen';
  return {
    name: toolName(b.id),
    title: b.titel,
    description: b.beschreibung,
    inputSchema: { type: 'object', ...b.eingaben },
    annotations: {
      title: b.titel,
      readOnlyHint: read,
      destructiveHint: false,
      idempotentHint: read,
      openWorldHint: false,
    },
  };
}
