import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { parse, serialize } from '@lv-studio/stapel';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultRegistry } from './commands-source.js';
import { type Helper, startHelper } from './helper.js';
import { CODE, readOne, RowsBuffer } from './jsonrpc.js';
import type { CommandRegistry, CommandProposal } from './interface.js';
import { McpServer, type ServerEnvironment, toolName } from './server.js';
import { demoStack, demoText } from './test-data.js';

const NOW = '2026-10-22T08:00:00.000Z';
/** Every command, including the human-only ones, in the helper's shape. */
const ALL = defaultRegistry.erlaubteBefehle('mensch');
const MODERN_META = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientCapabilities': {},
  'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
};

/* ---------- in-memory server (no files) ---------- */

function storageServer(registry: CommandRegistry = defaultRegistry) {
  const saved: CommandProposal[] = [];
  const protocol: unknown[] = [];
  const u: ServerEnvironment = {
    registry,
    projekt: () => ({ ok: true, stapel: demoStack() }),
    vorschlaege: () => saved,
    speichere: (newOnes) => {
      saved.push(...newOnes);
      return newOnes;
    },
    protokoll: (e) => protocol.push(e),
    jetzt: () => NOW,
  };
  const server = new McpServer(u);
  // biome-ignore lint/suspicious/noExplicitAny: test access to JSON results
  const call = async (msg: unknown): Promise<any> => {
    const out = await server.verarbeiteZeile(JSON.stringify(msg));
    return out === null ? null : JSON.parse(out);
  };
  const init = () =>
    call({
      jsonrpc: '2.0',
      id: 0,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 't', version: '1' },
      },
    });
  return { server, rufe: call, init, gespeichert: saved, protokoll: protocol };
}

describe('JSON-RPC framing (stdio: newline-delimited)', () => {
  it('splits chunks into lines, keeps a partial line, tolerates CRLF', async () => {
    const p = new RowsBuffer();
    expect(p.nimm('{"a":1}\n{"b"')).toEqual(['{"a":1}']);
    expect(p.nimm(':2}\r\n\n{"c":3}')).toEqual(['{"b":2}']);
    expect(p.ende()).toEqual(['{"c":3}']);
  });

  it('answers malformed input with the JSON-RPC error codes', async () => {
    expect(readOne('{nope')).toMatchObject({
      art: 'fehler',
      antwort: { id: null, error: { code: CODE.PARSE_ERROR } },
    });
    expect(readOne('[{"jsonrpc":"2.0","id":1,"method":"ping"}]')).toMatchObject({
      antwort: { error: { code: CODE.INVALID_REQUEST } },
    });
    expect(readOne('{"jsonrpc":"1.0","id":1,"method":"ping"}')).toMatchObject({
      antwort: { id: 1, error: { code: CODE.INVALID_REQUEST } },
    });
    expect(readOne('{"jsonrpc":"2.0","id":null,"method":"ping"}')).toMatchObject({
      antwort: { error: { code: CODE.INVALID_REQUEST } },
    });
    expect(readOne('{"jsonrpc":"2.0","method":"notifications/initialized"}').art).toBe(
      'benachrichtigung',
    );
  });

  it('never answers a notification and writes one line per response', async () => {
    const { server, init } = storageServer();
    await init();
    expect(
      await server.verarbeiteZeile('{"jsonrpc":"2.0","method":"notifications/initialized"}'),
    ).toBeNull();
    const out = await server.verarbeiteZeile(
      '{"jsonrpc":"2.0","id":"a","method":"resources/read","params":{"uri":"lvstudio://projekt/lv"}}',
    );
    expect(out?.endsWith('\n')).toBe(true);
    expect(out?.slice(0, -1).includes('\n')).toBe(false); // the LV text has newlines, the line has none
  });
});

describe('lifecycle', () => {
  it('legacy: initialize echoes a supported version and states capabilities', async () => {
    const { rufe: call, init } = storageServer();
    expect((await call({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).error.code).toBe(
      CODE.INVALID_REQUEST,
    );
    expect((await call({ jsonrpc: '2.0', id: 2, method: 'ping' })).result).toEqual({});
    const r = (await init()).result;
    expect(r.protocolVersion).toBe('2025-11-25');
    expect(r.capabilities).toMatchObject({ tools: {}, resources: {} });
    expect(r.serverInfo.name).toBe('lv-studio-mcp');
    expect(typeof r.instructions).toBe('string');
    expect(
      (await call({ jsonrpc: '2.0', id: 3, method: 'tools/list' })).result.tools.length,
    ).toBeGreaterThan(0);
  });

  it('legacy: an unknown version is answered with the latest legacy one', async () => {
    const { rufe: call } = storageServer();
    const r = await call({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2099-01-01', capabilities: {} },
    });
    expect(r.result.protocolVersion).toBe('2025-11-25');
    expect(
      (
        await call({
          jsonrpc: '2.0',
          id: 2,
          method: 'initialize',
          params: { protocolVersion: '2025-06-18', capabilities: {} },
        })
      ).result.protocolVersion,
    ).toBe('2025-06-18');
  });

  it('modern 2026-07-28: no handshake, _meta per request, resultType and serverInfo', async () => {
    const { rufe: call } = storageServer();
    const d = (
      await call({
        jsonrpc: '2.0',
        id: 'd',
        method: 'server/discover',
        params: { _meta: MODERN_META },
      })
    ).result;
    expect(d.resultType).toBe('complete');
    expect(d.supportedVersions).toContain('2026-07-28');
    expect(d.supportedVersions).toContain('2025-11-25');
    expect(d._meta['io.modelcontextprotocol/serverInfo'].name).toBe('lv-studio-mcp');
    const t = (
      await call({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: { _meta: MODERN_META },
      })
    ).result;
    expect(t.resultType).toBe('complete');
    expect(t.tools.length).toBeGreaterThan(0);
  });

  it('modern: unsupported version → -32022 with the supported list; missing capabilities → -32602', async () => {
    const { rufe: call } = storageServer();
    const e = (
      await call({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {
          _meta: { ...MODERN_META, 'io.modelcontextprotocol/protocolVersion': '1900-01-01' },
        },
      })
    ).error;
    expect(e.code).toBe(-32022);
    expect(e.data).toMatchObject({ requested: '1900-01-01' });
    expect(e.data.supported).toContain('2026-07-28');
    const { 'io.modelcontextprotocol/clientCapabilities': _weg, ...without } = MODERN_META;
    expect(
      (await call({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: without } })).error
        .code,
    ).toBe(CODE.INVALID_PARAMS);
    expect((await call({ jsonrpc: '2.0', id: 3, method: 'server/discover' })).error.code).toBe(
      CODE.INVALID_PARAMS,
    );
  });

  it('unknown methods → -32601; unknown resource → -32002 legacy, -32602 modern', async () => {
    const { rufe: call, init } = storageServer();
    await init();
    expect((await call({ jsonrpc: '2.0', id: 1, method: 'prompts/list' })).error.code).toBe(
      CODE.METHOD_NOT_FOUND,
    );
    expect(
      (
        await call({
          jsonrpc: '2.0',
          id: 2,
          method: 'resources/read',
          params: { uri: 'lvstudio://x' },
        })
      ).error.code,
    ).toBe(-32002);
    expect(
      (
        await call({
          jsonrpc: '2.0',
          id: 3,
          method: 'resources/read',
          params: { uri: 'lvstudio://x', _meta: MODERN_META },
        })
      ).error.code,
    ).toBe(CODE.INVALID_PARAMS);
  });
});

describe('tools/list follows the guard rails', () => {
  it('exposes exactly the lesen + vorschlagen commands allowed for claude-mcp, never an aendern one', async () => {
    const { rufe: call, init } = storageServer();
    await init();
    const tools = (await call({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).result.tools as {
      name: string;
      inputSchema: unknown;
    }[];
    const expected = defaultRegistry
      .erlaubteBefehle('claude-mcp')
      .filter((b) => b.klasse !== 'aendern')
      .map((b) => toolName(b.id));
    expect(tools.map((t) => t.name)).toEqual(expected);
    const change = ALL.filter((b) => b.klasse === 'aendern').map((b) => toolName(b.id));
    expect(change.length).toBeGreaterThan(0);
    for (const n of change) expect(tools.map((t) => t.name)).not.toContain(n);
    for (const t of tools) {
      expect(t.name).toMatch(/^[A-Za-z0-9_.-]{1,128}$/);
      expect(t.inputSchema).toMatchObject({ type: 'object' });
    }
  });

  it('refuses an aendern command even if a registry wrongly lets it through', async () => {
    const lax: CommandRegistry = { ...defaultRegistry, erlaubteBefehle: () => ALL };
    const { rufe: call, init } = storageServer(lax);
    await init();
    const names = (await call({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).result.tools.map(
      (t: { name: string }) => t.name,
    );
    expect(names).not.toContain('menge_setzen');
    const r = await call({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'menge_setzen',
        arguments: { spur: 'bodenbelag/lv-erstellung', oz: '01.0010', menge: 1, grund: 'x' },
      },
    });
    expect(r.error.code).toBe(CODE.INVALID_PARAMS);
  });
});

describe('tools/call', () => {
  it('invalid params: missing name, non-object arguments, unknown tool → -32602; schema violation → isError', async () => {
    const { rufe: call, init, gespeichert: saved, protokoll: protocol } = storageServer();
    await init();
    expect(
      (await call({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {} })).error.code,
    ).toBe(CODE.INVALID_PARAMS);
    expect(
      (
        await call({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'lv_lesen', arguments: [] },
        })
      ).error.code,
    ).toBe(CODE.INVALID_PARAMS);
    expect(
      (await call({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'shell.exec' } }))
        .error.code,
    ).toBe(CODE.INVALID_PARAMS);
    const r = (
      await call({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'vorschlag_kurztext',
          arguments: { spur: 'bodenbelag/lv-erstellung', oz: '01.0010', text: 'Untergrund säubern' },
        },
      })
    ).result;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/begruendung: fehlt/);
    const foreignOz = (
      await call({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'vorschlag_langtext',
          arguments: { spur: 'bodenbelag/lv-erstellung', oz: '99.9999', text: 'x', begruendung: 'fehlt' },
        },
      })
    ).result;
    expect(foreignOz.isError).toBe(true);
    expect(saved).toHaveLength(0);
    expect(
      protocol.filter((e) => (e as { ergebnis: string }).ergebnis === 'abgelehnt'),
    ).toHaveLength(3);
  });
});

/* ---------- with files ---------- */

let folder: string;
let helper: Helper | null = null;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-mcp-'));
});
afterEach(async () => {
  await helper?.schliessen();
  helper = null;
  fs.rmSync(folder, { recursive: true, force: true });
});

function projectFile(): string {
  const p = path.join(folder, 'Lindenhof.lvprojekt');
  fs.writeFileSync(p, demoText(), 'utf8');
  return p;
}

const hash = (p: string) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

async function connect(project: string, extra: Partial<Parameters<typeof startHelper>[0]> = {}) {
  const on = new PassThrough();
  const from = new PassThrough();
  const messages: string[] = [];
  helper = await startHelper({
    projekt: project,
    ein: on,
    aus: from,
    meldung: (t) => messages.push(t),
    jetzt: () => NOW,
    ruheMs: 30,
    ...extra,
  });
  const buffer = new RowsBuffer();
  const waiting: ((x: unknown) => void)[] = [];
  from.setEncoding('utf8');
  from.on('data', (s: string) => {
    for (const z of buffer.nimm(s)) waiting.shift()?.(JSON.parse(z));
  });
  // biome-ignore lint/suspicious/noExplicitAny: test access to JSON results
  const call = (msg: unknown): Promise<any> =>
    new Promise((ok) => {
      waiting.push(ok);
      on.write(`${JSON.stringify(msg)}\n`);
    });
  await call({
    jsonrpc: '2.0',
    id: 0,
    method: 'initialize',
    params: { protocolVersion: '2025-11-25', capabilities: {} },
  });
  on.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  return { rufe: call, meldungen: messages, helfer: helper };
}

const longTextCall = (id: number, oz: string, longText: string) => ({
  jsonrpc: '2.0',
  id,
  method: 'tools/call',
  params: {
    name: 'vorschlag_langtext',
    arguments: { spur: 'bodenbelag/lv-erstellung', oz, text: longText, begruendung: 'Langtext fehlt' },
  },
});

describe('proposal file, never the project', () => {
  it('appends proposals atomically to <projekt>.vorschlaege.json and leaves the project byte-identical', async () => {
    const project = projectFile();
    const previousValue = hash(project);
    const mtime = fs.statSync(project).mtimeMs;
    const { rufe: call } = await connect(project);

    const r1 = await call(
      longTextCall(1, '01.0020', 'Grundierung mit Dispersionsvorstrich, lösemittelfrei.'),
    );
    expect(r1.result.isError).toBe(false);
    const r2 = await call(
      longTextCall(
        2,
        '01.0030',
        'Linoleum nach DIN EN ISO 24011, 2,5 mm, vollflächig verkleben.',
      ),
    );
    expect(r2.result.isError).toBe(false);

    const file = JSON.parse(fs.readFileSync(`${project}.vorschlaege.json`, 'utf8'));
    expect(file.format).toBe('lvstudio-vorschlaege/1');
    expect(file.projekt).toMatchObject({
      name: 'Bürohaus Lindenhof',
      datei: 'Lindenhof.lvprojekt',
    });
    const vs = file.vorschlaege as CommandProposal[];
    expect(vs.map((v) => [v.befehl, v.ziel, v.quelle, v.status, v.bisher])).toEqual([
      [
        'vorschlag_langtext',
        { art: 'langtext', ref: '01.0020', spur: 'bodenbelag/lv-erstellung' },
        { pfad: 'claude-mcp', modell: '' },
        'offen',
        '',
      ],
      [
        'vorschlag_langtext',
        { art: 'langtext', ref: '01.0030', spur: 'bodenbelag/lv-erstellung' },
        { pfad: 'claude-mcp', modell: '' },
        'offen',
        '',
      ],
    ]);
    for (const v of vs) expect(v.id).toMatch(/^v-[0-9a-f]{8}$/);

    expect(hash(project)).toBe(previousValue);
    expect(fs.statSync(project).mtimeMs).toBe(mtime);
    expect(fs.readdirSync(folder).filter((f) => f.endsWith('.tmp'))).toEqual([]);

    const log = fs
      .readFileSync(`${project}.mcp-protokoll.jsonl`, 'utf8')
      .trim()
      .split('\n')
      .map((z) => JSON.parse(z));
    expect(log.filter((e) => e.methode === 'tools/call').map((e) => e.vorschlaege)).toEqual(
      vs.map((v) => [v.id]),
    );
  });

  it('writes the same proposal once', async () => {
    const project = projectFile();
    const { rufe: call } = await connect(project);
    await call(longTextCall(1, '01.0020', 'Grundierung, lösemittelfrei.'));
    const r = await call(longTextCall(2, '01.0020', 'Grundierung, lösemittelfrei.'));
    expect(r.result.isError).toBe(false);
    expect(r.result.content[0].text).toMatch(/nicht doppelt/);
    const file = JSON.parse(fs.readFileSync(`${project}.vorschlaege.json`, 'utf8'));
    expect(file.vorschlaege).toHaveLength(1);
  });

  it('refuses to overwrite a proposal file in a foreign format', async () => {
    const project = projectFile();
    fs.writeFileSync(`${project}.vorschlaege.json`, '{"etwas":"anderes"}');
    const { rufe: call } = await connect(project);
    const r = await call(longTextCall(1, '01.0020', 'x'));
    expect(r.result.isError).toBe(true);
    expect(fs.readFileSync(`${project}.vorschlaege.json`, 'utf8')).toBe('{"etwas":"anderes"}');
  });
});

describe('file watch', () => {
  it('re-reads the project after the planner saves it', async () => {
    const project = projectFile();
    const { rufe: call, meldungen: messages } = await connect(project);
    const s = parse(fs.readFileSync(project, 'utf8'));
    fs.writeFileSync(
      project,
      serialize({
        ...s,
        name: 'Bürohaus Lindenhof, Stand 2',
        changed: '2026-10-22T09:00:00.000Z',
      }),
    );
    for (let i = 0; i < 100 && !messages.some((m) => m.startsWith('Projekt neu gelesen')); i++) {
      await new Promise((ok) => setTimeout(ok, 20));
    }
    expect(messages.some((m) => m.startsWith('Projekt neu gelesen (Datei geändert)'))).toBe(true);
    const r = await call({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'stapel_lesen', arguments: {} },
    });
    expect(r.result.content[0].text).toContain('Stand 2');
  });

  it('keeps the last good state while the file is half-written', async () => {
    const project = projectFile();
    const { rufe: call, helfer: h } = await connect(project);
    fs.writeFileSync(project, '{"format":"lvprojekt/1", "na');
    h.neuLaden();
    const r = await call({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'stapel_lesen', arguments: {} },
    });
    expect(r.result.content[0].text).toContain('Bürohaus Lindenhof');
  });
});

/* ---------- live endpoint ---------- */

function fetchOne(
  port: number,
  filePath: string,
  header: Record<string, string> = {},
  method = 'GET',
): Promise<{ status: number; kopf: http.IncomingHttpHeaders; text: string }> {
  return new Promise((ok, noAnswer) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: filePath, method: method, headers: header },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (s) => {
          text += s;
        });
        res.on('end', () => ok({ status: res.statusCode ?? 0, kopf: res.headers, text }));
      },
    );
    req.on('error', noAnswer);
    req.end();
  });
}

describe('live endpoint (127.0.0.1, token)', () => {
  it('requires the token, checks Host and Origin, serves proposals and streams new ones', async () => {
    const project = projectFile();
    const TOKEN = 'a'.repeat(32);
    const { rufe: call, helfer: h } = await connect(project, {
      live: true,
      liveToken: TOKEN,
      origin: 'http://localhost:5173',
    });
    const live = h.live;
    if (!live) throw new Error('kein Live-Server');
    expect(live.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const connection = JSON.parse(fs.readFileSync(`${project}.mcp-verbindung.json`, 'utf8'));
    expect(connection).toMatchObject({ url: live.url, token: TOKEN });

    const p = live.port;
    expect((await fetchOne(p, '/vorschlaege')).status).toBe(401);
    expect((await fetchOne(p, `/vorschlaege?token=${'b'.repeat(32)}`)).status).toBe(401);
    expect((await fetchOne(p, '/vorschlaege', { Authorization: `Bearer ${TOKEN}` })).status).toBe(200);
    expect(
      (await fetchOne(p, `/vorschlaege?token=${TOKEN}`, { Host: `evil.example:${p}` })).status,
    ).toBe(421);
    expect(
      (await fetchOne(p, `/vorschlaege?token=${TOKEN}`, { Origin: 'https://evil.example' })).status,
    ).toBe(403);
    const fromFile = await fetchOne(p, `/vorschlaege?token=${TOKEN}`, { Origin: 'null' });
    expect(fromFile.status).toBe(200);
    expect(fromFile.kopf['access-control-allow-origin']).toBe('null');
    const dev = await fetchOne(p, `/vorschlaege?token=${TOKEN}`, { Origin: 'http://localhost:5173' });
    expect(dev.kopf['access-control-allow-origin']).toBe('http://localhost:5173');
    expect((await fetchOne(p, `/vorschlaege?token=${TOKEN}`, {}, 'POST')).status).toBe(405);
    const pre = await fetchOne(
      p,
      '/ereignisse',
      {
        Origin: 'null',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Private-Network': 'true',
      },
      'OPTIONS',
    );
    expect(pre.status).toBe(204);
    expect(pre.kopf['access-control-allow-private-network']).toBe('true');

    // SSE: a proposal made through MCP arrives on the stream.
    const eventName = new Promise<string>((ok, noAnswer) => {
      const req = http.get(
        { host: '127.0.0.1', port: p, path: `/ereignisse?token=${TOKEN}` },
        (res) => {
          expect(res.headers['content-type']).toMatch(/text\/event-stream/);
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (s) => {
            text += s;
            if (text.includes('event: vorschlag')) {
              ok(text);
              req.destroy();
            }
          });
          res.once('data', () => {
            void call(longTextCall(1, '01.0020', 'Grundierung, lösemittelfrei.'));
          });
        },
      );
      req.on('error', (e) => {
        if (!(e as NodeJS.ErrnoException).code?.includes('ECONNRESET')) noAnswer(e);
      });
    });
    const text = await eventName;
    expect(text).toContain('id: 0');
    expect(text).toContain('"ziel":{"art":"langtext","ref":"01.0020","spur":"bodenbelag/lv-erstellung"}');
    const list = JSON.parse((await fetchOne(p, `/vorschlaege?token=${TOKEN}`)).text);
    expect(list.vorschlaege).toHaveLength(1);
  });
});
