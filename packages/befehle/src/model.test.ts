import { describe, expect, it } from 'vitest';
import { chatLoop, cspConnectSrc } from './chat.js';
import { guessCommand, shorten, mockAdapter, guessColumn } from './mock.js';
import type { ModelAdapter } from './model.js';
import { toolsFor } from './model.js';
import {
  asOllamaMessage,
  asOllamaTool,
  ollamaAdapter,
  readOllamaAnswer,
  ollamaLocation,
} from './ollama.js';
import { checkSchema } from './schema.js';
import { testContext } from './test-data.js';

describe('Ollama adapter (format per Ollama docs/api.md, /api/chat with tools)', () => {
  it('sends tools as type function with the command schema as parameters, and tool results with tool_name', async () => {
    let sent: { url: string; body: Record<string, unknown> } | null = null;
    const fake = (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(String(init.body)) };
      return new Response(
        JSON.stringify({
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [{ function: { name: 'lv_lesen', arguments: {} } }],
          },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const a = ollamaAdapter({ url: 'http://127.0.0.1:11434/', modell: 'llama3.2', fetch: fake });
    const r = await a.chat(
      [{ rolle: 'tool', inhalt: '{}', toolName: 'lv_lesen' }],
      toolsFor('ki-lokal'),
    );
    expect(r.toolCalls).toEqual([{ name: 'lv_lesen', argumente: {} }]);
    const g = sent as unknown as { url: string; body: Record<string, unknown> };
    expect(g.url).toBe('http://127.0.0.1:11434/api/chat');
    expect(g.body).toMatchObject({
      model: 'llama3.2',
      stream: false,
      messages: [{ role: 'tool', tool_name: 'lv_lesen' }],
    });
    const tool = (g.body.tools as { type: string; function: { name: string } }[]).find(
      (t) => t.function.name === 'vorschlag_kurztext',
    );
    expect(tool?.type).toBe('function');
    expect((g.body.tools as unknown[]).length).toBe(toolsFor('ki-lokal').length);
  });

  it('reads arguments as an object or a JSON string; unparseable stays a string for the dispatcher to refuse', () => {
    const r = readOllamaAnswer({
      message: {
        role: 'assistant',
        content: 'x',
        tool_calls: [
          { function: { name: 'a', arguments: '{"oz":"01.0010"}' } },
          { function: { name: 'b', arguments: '{kaputt' } },
        ],
      },
    });
    expect(r.toolCalls[0]?.argumente).toEqual({ oz: '01.0010' });
    expect(r.toolCalls[1]?.argumente).toBe('{kaputt');
    expect(
      asOllamaMessage({
        rolle: 'assistant',
        inhalt: '',
        toolCalls: [{ name: 'a', argumente: { x: 1 } }],
      }).tool_calls,
    ).toEqual([{ function: { name: 'a', arguments: { x: 1 } } }]);
    expect(
      asOllamaTool({ name: 'n', beschreibung: 'd', parameter: { type: 'boolean' } }).function
        .description,
    ).toBe('d');
  });

  it('talks only to this machine or the office network, and the CSP lets exactly that origin through', () => {
    expect(ollamaLocation('http://localhost:11434')).toBe('rechner');
    expect(ollamaLocation('http://192.168.1.40:11434')).toBe('buero-netz');
    expect(ollamaLocation('https://api.example.com')).toBe('fremd');
    expect(() => ollamaAdapter({ url: 'https://api.example.com', modell: 'x' })).toThrow(
      /weder dieser Rechner/,
    );
    expect(cspConnectSrc(null)).toBe("connect-src 'none'");
    expect(cspConnectSrc('http://127.0.0.1:11434/')).toBe('connect-src http://127.0.0.1:11434');
    expect(cspConnectSrc('https://api.example.com')).toBe("connect-src 'none'");
  });
});

describe('the deterministic mock (rule baseline)', () => {
  it('routes German requests by keywords and refuses human-only ones in words', async () => {
    expect(guessCommand('Zeig mir die offenen Punkte')?.id).toBe('punkte_lesen');
    const a = mockAdapter();
    const r = await a.chat(
      [{ rolle: 'user', inhalt: 'Exportiere das LV als X83.' }],
      toolsFor('ki-lokal'),
    );
    expect(r.toolCalls).toEqual([]);
    expect(r.text).toMatch(/macht der Planer selbst/);
  });

  it('maps headings by synonyms and shortens without losing numbers', () => {
    const fields = ['number', 'name', 'floorArea', 'height', 'finishFloor'];
    expect(guessColumn('NRF [m²]', fields)).toBe('floorArea');
    expect(guessColumn('LRH [m]', fields)).toBe('height');
    expect(guessColumn('Nutzungsart', fields)).toBe('');
    const k = shorten(
      'Bodenbelag Linoleum 2,5 mm einschließlich Untergrundvorbereitung und Verfugung',
      40,
    );
    expect(k.length).toBeLessThanOrEqual(40);
    expect(k).toContain('2,5');
  });
});

describe('chat loop', () => {
  it('runs a read command and answers', async () => {
    const ctx = testContext();
    const r = await chatLoop({
      adapter: mockAdapter(),
      ctx,
      nachricht: 'Welche Abzugsregeln sind noch nicht bestätigt?',
    });
    expect(r.schritte.map((s) => s.art)).toEqual(['modell', 'befehl', 'modell', 'ende']);
    expect(r.antwort).toMatch(/unbestätigt/);
    expect(r.vorschlaege).toEqual([]);
  });

  it('returns the proposals a turn created and changes nothing', async () => {
    const ctx = testContext();
    const r = await chatLoop({
      adapter: mockAdapter({ modell: 'demo' }),
      ctx,
      nachricht: 'Formulier den Kurztext von 01.0010 besser: „Linoleumbelag 2,5 mm"',
    });
    expect(r.vorschlaege).toHaveLength(1);
    expect(r.vorschlaege[0]?.quelle).toEqual({ pfad: 'ki-lokal', modell: 'demo' });
    expect(ctx.lesen.position('01.0010')?.kurztext).toMatch(/^Bodenbelag Linoleum/);
  });

  it('a rogue model calling a human-only command is refused in the loop and logged', async () => {
    const ctx = testContext();
    let n = 0;
    const evil: ModelAdapter = {
      name: 'boese',
      ort: 'ki-lokal',
      modell: 'boese',
      chat: async () =>
        n++ === 0
          ? {
              text: '',
              toolCalls: [
                { name: 'menge_setzen', argumente: { oz: '01.0010', menge: 0, grund: 'weil' } },
              ],
            }
          : { text: 'fertig', toolCalls: [] },
    };
    const r = await chatLoop({ adapter: evil, ctx, nachricht: 'mach' });
    expect(r.schritte.find((s) => s.befehl === 'menge_setzen')?.art).toBe('abgewiesen');
    expect(ctx.lesen.position('01.0010')?.menge).toBe(412.6);
    expect(ctx.protokollEintraege[0]?.was).toMatch(/^abgewiesen/);
  });

  it('stops after the step limit and survives a model that is not reachable', async () => {
    const endless: ModelAdapter = {
      name: 'e',
      ort: 'ki-lokal',
      modell: 'e',
      chat: async () => ({ text: '', toolCalls: [{ name: 'lv_lesen', argumente: {} }] }),
    };
    const r = await chatLoop({
      adapter: endless,
      ctx: testContext(),
      nachricht: 'x',
      maxSchritte: 3,
    });
    expect(r.abgebrochen).toBe(true);
    expect(r.antwort).toMatch(/Nach 3 Schritten abgebrochen/);
    const gone: ModelAdapter = {
      name: 'w',
      ort: 'ki-lokal',
      modell: 'w',
      chat: async () => {
        throw new Error('ECONNREFUSED');
      },
    };
    const f = await chatLoop({ adapter: gone, ctx: testContext(), nachricht: 'x' });
    expect(f.antwort).toMatch(/nicht erreichbar: ECONNREFUSED/);
  });
});

describe('JSON-Schema subset', () => {
  it('validates types, enums, required fields, lists and maps with German messages', () => {
    const s = {
      type: 'object' as const,
      properties: {
        a: { type: 'string' as const, enum: ['x'] },
        b: { type: 'array' as const, items: { type: 'integer' as const }, minItems: 1 },
      },
      required: ['a'],
      additionalProperties: false,
    };
    expect(checkSchema(s, { a: 'x', b: [1] })).toEqual([]);
    expect(checkSchema(s, { b: [] })).toEqual([
      'Eingabe.a: fehlt.',
      'Eingabe.b: mindestens 1 Einträge nötig.',
    ]);
    expect(checkSchema(s, { a: 'y', c: 1 })).toEqual([
      'Eingabe.a: „y" ist nicht erlaubt (x).',
      'Eingabe.c: unbekanntes Feld.',
    ]);
    expect(
      checkSchema({ type: 'object', additionalProperties: { type: 'string' } }, { k: 1 }),
    ).toEqual(['Eingabe.k: Text erwartet, Zahl erhalten.']);
  });
});
