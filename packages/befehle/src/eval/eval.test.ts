import { describe, expect, it } from 'vitest';
import { mockAdapter } from '../mock.js';
import type { ModelAdapter } from '../model.js';
import { COMMANDS } from '../register.js';
import { reportText, rate, EVAL_CASES, shortTextCorrect } from './rate.js';

describe('evaluation harness', () => {
  it('has 30+ German requests whose expected commands exist, human-only ones named', () => {
    const f = EVAL_CASES.befehlswahl.faelle;
    expect(f.length).toBeGreaterThanOrEqual(30);
    const ids = new Set(COMMANDS.map((b) => b.id));
    for (const x of f) {
      if (x.erwartet === null)
        expect(ids.has((x as { nurMensch?: string }).nurMensch ?? '')).toBe(true);
      else expect(ids.has(x.erwartet), x.id).toBe(true);
    }
  });

  it('scores the mock (CI baseline) on all three tasks', async () => {
    let t = 0;
    const r = await rate(mockAdapter(), () => (t += 5));
    const [choice, columns, short] = r.aufgaben;
    expect(choice?.anzahl).toBe(EVAL_CASES.befehlswahl.faelle.length);
    // The baseline as measured on 22 Oct 2026: a model must beat these.
    expect(choice?.quote).toBeGreaterThanOrEqual(0.7);
    expect(columns?.quote).toBeGreaterThanOrEqual(0.9);
    expect(columns?.falschSicher).toBe(0);
    expect(short?.quote).toBeGreaterThanOrEqual(0.75);
    expect(reportText(r)).toMatch(/^Modell mock \(ki-lokal\)/);
  });

  it('counts refusals, invalid calls and errors of a bad model instead of crashing', async () => {
    const bad: ModelAdapter = {
      name: 'schlecht',
      ort: 'ki-lokal',
      modell: 's',
      chat: async (n) => {
        const t = n[n.length - 1]?.inhalt ?? '';
        if (t.includes('Exportiere')) throw new Error('weg');
        if (t.includes('Spalten:'))
          return {
            text: '',
            toolCalls: [{ name: 'vorschlag_spaltenzuordnung', argumente: 'kaputt' }],
          };
        return {
          text: '',
          toolCalls: [{ name: t.length % 2 ? 'menge_setzen' : 'gibt_es_nicht', argumente: {} }],
        };
      },
    };
    const r = await rate(bad);
    const [choice, columns, short] = r.aufgaben;
    expect(choice?.fehler).toBe(1);
    expect((choice?.ablehnungen ?? 0) + (choice?.ungueltig ?? 0)).toBeGreaterThan(20);
    expect(columns?.ungueltig).toBe(EVAL_CASES.spaltenzuordnung.faelle.length);
    expect(short?.richtig).toBe(0);
  });

  it('judges a shortened text by counting: length, numbers, required words', () => {
    const f = {
      kurztext: 'Sockelleiste Holz Eiche, Höhe 60 mm',
      max: 30,
      pflicht: ['Sockelleiste', '60'],
    };
    expect(shortTextCorrect(f, 'Sockelleiste Eiche, 60 mm')).toBe(true);
    expect(shortTextCorrect(f, 'Sockelleiste Eiche, 80 mm')).toBe(false);
    expect(shortTextCorrect(f, 'Sockelleiste Holz Eiche, Höhe 60 mm')).toBe(false);
  });
});
