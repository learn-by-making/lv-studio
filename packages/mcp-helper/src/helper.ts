/**
 * Wires the server to the files and the streams. `cli.ts` calls this with
 * stdin/stdout; tests call it with in-memory streams and a temp folder.
 */
import * as fs from 'node:fs';
import type { Readable, Writable } from 'node:stream';
import type { ProjectStack } from '@lv-studio/stapel';
import { defaultRegistry } from './commands-source.js';
import {
  watchProject,
  appendProposals,
  readProject,
  readProposals,
  type Paths,
  pathsFor,
  log,
  writeAtomic,
} from './files.js';
import { RowsBuffer } from './jsonrpc.js';
import { type LiveServer, startLive } from './live.js';
import { type CommandRegistry, PROPOSAL_FORMAT, type ProposalFile } from './interface.js';
import { McpServer, type ProjectState } from './server.js';

export interface HelperOptions {
  projekt: string;
  ein: Readable;
  aus: Writable;
  /** Diagnostics (stderr). */
  meldung?: (text: string) => void;
  /** Start the loopback endpoint for the page. */
  live?: boolean;
  origin?: string;
  liveToken?: string;
  registry?: CommandRegistry;
  jetzt?: () => string;
  /** Debounce of the file watch, ms. */
  ruheMs?: number;
}

export interface Helper {
  pfade: Paths;
  server: McpServer;
  live: LiveServer | null;
  /** Re-read the project now (the watch calls this). */
  neuLaden: () => void;
  /** Resolves when the input stream ended. */
  beendet: Promise<void>;
  schliessen: () => Promise<void>;
}

interface Loaded {
  stapel: ProjectStack;
  mtimeMs: number;
  size: number;
}

export async function startHelper(o: HelperOptions): Promise<Helper> {
  const paths = pathsFor(o.projekt);
  const message = o.meldung ?? ((t: string) => process.stderr.write(`lv-studio-mcp: ${t}\n`));
  const now = o.jetzt ?? (() => new Date().toISOString());
  let loaded: Loaded | null = null;
  let loadError = '';
  let live: LiveServer | null = null;

  const load = (occasion: string): void => {
    try {
      const st = fs.statSync(paths.projekt);
      if (loaded && st.mtimeMs === loaded.mtimeMs && st.size === loaded.size) return;
      const stack = readProject(paths.projekt);
      const isNew = loaded !== null;
      loaded = { stapel: stack, mtimeMs: st.mtimeMs, size: st.size };
      loadError = '';
      if (isNew) {
        message(`Projekt neu gelesen (${occasion}), Stand ${stack.changed}`);
        live?.projektNeu(stack.changed);
      }
    } catch (e) {
      loadError = (e as Error).message;
      // Keep the last good state: a save in progress is often briefly invalid.
      message(
        `Projekt nicht lesbar (${occasion}): ${loadError}${loaded ? ' — letzter Stand bleibt' : ''}`,
      );
    }
  };
  load('Start');

  const project = (): ProjectState => {
    load('Anfrage'); // cheap stat; catches changes a watch on a network drive misses
    return loaded
      ? { ok: true, stapel: loaded.stapel }
      : { ok: false, grund: loadError || 'unbekannt' };
  };

  const projectHeader = () => ({
    id: loaded?.stapel.id ?? '',
    name: loaded?.stapel.name ?? '',
    datei: paths.projekt.split(/[\\/]/).pop() ?? '',
  });

  const server = new McpServer({
    registry: o.registry ?? defaultRegistry,
    projekt: project,
    vorschlaege: () => readProposals(paths.vorschlaege),
    speichere: (newOnes, stack) => {
      const { alle: all, geschrieben: written } = appendProposals(
        paths,
        { id: stack.id, name: stack.name },
        newOnes,
      );
      live?.neueVorschlaege(written, all.length - written.length);
      return written;
    },
    protokoll: (e) => log(paths.protokoll, e),
    jetzt: now,
  });

  if (o.live) {
    live = await startLive({
      datei: (): ProposalFile => ({
        format: PROPOSAL_FORMAT,
        projekt: projectHeader(),
        vorschlaege: readProposals(paths.vorschlaege),
      }),
      ...(o.origin ? { origin: o.origin } : {}),
      ...(o.liveToken ? { token: o.liveToken } : {}),
    });
    writeAtomic(
      paths.verbindung,
      `${JSON.stringify(
        {
          format: 'lvstudio-mcp-verbindung/1',
          url: live.url,
          token: live.token,
          pid: process.pid,
          gestartet: now(),
        },
        null,
        2,
      )}\n`,
    );
    message(`Live-Verbindung: ${live.url}/ereignisse?token=${live.token}`);
  }

  const stopWatching = watchProject(paths.projekt, () => load('Datei geändert'), o.ruheMs);

  const buffer = new RowsBuffer();
  // One request at a time, in order: answers keep the order of the questions
  // and two proposals never race for the proposal file.
  let chain: Promise<void> = Promise.resolve();
  const write = (line: string) => {
    chain = chain.then(async () => {
      const out = await server.verarbeiteZeile(line);
      if (out) o.aus.write(out);
    });
  };
  o.ein.setEncoding('utf8');
  const ended = new Promise<void>((ok) => {
    o.ein.on('data', (chunk: string) => {
      for (const z of buffer.nimm(chunk)) write(z);
    });
    o.ein.on('end', () => {
      for (const z of buffer.ende()) write(z);
      void chain.then(ok);
    });
    o.ein.on('close', () => void chain.then(ok));
  });

  const closeAll = async () => {
    stopWatching();
    if (live) {
      await live.schliessen();
      try {
        fs.unlinkSync(paths.verbindung);
      } catch {
        // already gone
      }
    }
  };

  return { pfade: paths, server, live, neuLaden: () => load('Datei geändert'), beendet: ended, schliessen: closeAll };
}
