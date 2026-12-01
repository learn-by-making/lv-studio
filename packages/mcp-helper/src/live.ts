/**
 * The live connection to the page (decision 0039): a small HTTP endpoint on the
 * loopback interface. Read-only; it serves proposals, nothing else.
 *
 *   GET /status       → { projekt, vorschlaege: n, projektStand }
 *   GET /vorschlaege  → the proposal file content (lvstudio-vorschlaege/1)
 *   GET /ereignisse   → Server-Sent Events: `vorschlag` (one per new proposal,
 *                       `id:` = its index), `projekt` (the project file was
 *                       re-read), `:` heartbeat every 15 s. `Last-Event-ID`
 *                       or `?ab=<n>` replays from that index.
 *
 * Rules: bound to 127.0.0.1 only, random port, a 128-bit token required on
 * every request (`Authorization: Bearer …` or `?token=` — EventSource cannot
 * set headers); `Host` must be the loopback address (DNS rebinding); a
 * request with an `Origin` is answered only for `null` (file://) or the one
 * configured origin. Only GET and OPTIONS.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CommandProposal, ProposalFile } from './interface.js';

export interface LiveOptions {
  /** Current proposal file content. */
  datei: () => ProposalFile;
  /** Allowed page origin besides `null`, e.g. `http://localhost:5173`. */
  origin?: string;
  /** Fixed token (tests); random otherwise. */
  token?: string;
  /** 0 = random. */
  port?: number;
  heartbeatMs?: number;
}

export interface LiveServer {
  url: string;
  port: number;
  token: string;
  /** Announce new proposals to every open event stream. */
  neueVorschlaege: (v: readonly CommandProposal[], fromIndex: number) => void;
  /** Announce that the project file was re-read. */
  projektNeu: (state: string) => void;
  schliessen: () => Promise<void>;
}

const HOST = '127.0.0.1';

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function startLive(o: LiveOptions): Promise<LiveServer> {
  const token = o.token ?? randomBytes(16).toString('hex');
  const streams = new Set<http.ServerResponse>();
  let port = 0;

  const allowedOrigin = (origin: string | undefined): string | null | false => {
    if (origin === undefined) return null; // not a browser cross-origin request
    if (origin === 'null') return 'null';
    if (o.origin && origin === o.origin) return origin;
    return false;
  };

  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    const allowed = allowedOrigin(origin);
    const header: Record<string, string> = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    };
    if (allowed) header['Access-Control-Allow-Origin'] = allowed;
    const end = (status: number, body: unknown) => {
      res.writeHead(status, { ...header, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    const host = req.headers.host ?? '';
    if (host !== `${HOST}:${port}` && host !== `localhost:${port}`)
      return end(421, { fehler: 'Falscher Host' });
    if (allowed === false) return end(403, { fehler: 'Origin nicht erlaubt' });

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...header,
        'Access-Control-Allow-Methods': 'GET',
        'Access-Control-Allow-Headers': 'Authorization, Last-Event-ID',
        'Access-Control-Max-Age': '600',
        // Chrome Private/Local Network Access preflight: answered only for an allowed origin.
        ...(allowed && req.headers['access-control-request-private-network'] === 'true'
          ? { 'Access-Control-Allow-Private-Network': 'true' }
          : {}),
      });
      return res.end();
    }
    if (req.method !== 'GET') return end(405, { fehler: 'Nur GET' });

    const url = new URL(req.url ?? '/', `http://${HOST}:${port}`);
    const auth = req.headers.authorization;
    const given = auth?.startsWith('Bearer ')
      ? auth.slice(7)
      : (url.searchParams.get('token') ?? '');
    if (!same(given, token)) return end(401, { fehler: 'Token fehlt oder falsch' });

    switch (url.pathname) {
      case '/status': {
        const d = o.datei();
        return end(200, { projekt: d.projekt, vorschlaege: d.vorschlaege.length });
      }
      case '/vorschlaege':
        return end(200, o.datei());
      case '/ereignisse': {
        res.writeHead(200, {
          ...header,
          'Content-Type': 'text/event-stream; charset=utf-8',
          Connection: 'keep-alive',
        });
        const fromIndex2 = Number(req.headers['last-event-id'] ?? url.searchParams.get('ab') ?? Number.NaN);
        const start = Number.isInteger(fromIndex2) ? fromIndex2 + 1 : 0;
        res.write('retry: 3000\n\n');
        o.datei()
          .vorschlaege.slice(start)
          .forEach((v, i) => {
            res.write(eventName('vorschlag', v, start + i));
          });
        streams.add(res);
        req.on('close', () => streams.delete(res));
        return;
      }
      default:
        return end(404, { fehler: 'Unbekannter Pfad' });
    }
  });

  await new Promise<void>((ok, noAnswer) => {
    server.once('error', noAnswer);
    server.listen(o.port ?? 0, HOST, () => ok());
  });
  port = (server.address() as AddressInfo).port;

  const heartbeat = setInterval(() => {
    for (const s of streams) s.write(': lebt\n\n');
  }, o.heartbeatMs ?? 15000);
  heartbeat.unref();

  return {
    url: `http://${HOST}:${port}`,
    port,
    token,
    neueVorschlaege: (vs, fromIndex) => {
      vs.forEach((v, i) => {
        const text = eventName('vorschlag', v, fromIndex + i);
        for (const s of streams) s.write(text);
      });
    },
    projektNeu: (state) => {
      const text = `event: projekt\ndata: ${JSON.stringify({ stand: state })}\n\n`;
      for (const s of streams) s.write(text);
    },
    schliessen: () =>
      new Promise<void>((ok) => {
        clearInterval(heartbeat);
        for (const s of streams) s.end();
        streams.clear();
        server.close(() => ok());
        server.closeAllConnections?.();
      }),
  };
}

function eventName(kindValue: string, data: unknown, id: number): string {
  return `id: ${id}\nevent: ${kindValue}\ndata: ${JSON.stringify(data)}\n\n`;
}
