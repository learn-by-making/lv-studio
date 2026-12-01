import * as fs from 'node:fs';
import * as os from 'node:os';
import { join } from 'node:path';
import { serializeProject } from '@lv-studio/core';
import { importGaeb } from '@lv-studio/gaeb';
import { emptyProject, type Position, type Project } from '@lv-studio/lv-model';
import { type AvaFile, readAvaFile } from '@lv-studio/rueckimport';
import { exampleStack, serialize, setContent } from '@lv-studio/stapel';
import { describe, expect, it } from 'vitest';
import { main } from './cli-commands.js';
import { LV_JSON_FORMAT, LV_JSON_SCHEMA, lvJson, readSource } from './index.js';

const FOLDER = join(import.meta.dirname, '..', '..', '..', 'beispiele', 'feuerwache-nordtor');
const X83 = '01_LV_Trockenbau_Nordtor.X83';
const X84 = '02_Angebot_Hanseklar_Trockenbau_Nordtor.X84';
const X86 = '03_Auftrag_Trockenbau_Nordtor.X86';
const text = (name: string) => fs.readFileSync(join(FOLDER, name), 'utf8');

function readArg(name: string): AvaFile {
  const r = readAvaFile(text(name), name);
  if (!r.ok) throw new Error(r.fehler);
  return r.datei;
}

function nordtor(): Project {
  const lv = importGaeb(text(X83), X83);
  const p: Project = { ...emptyProject('Feuerwache Nordtor (fiktiv)'), titles: lv.titles };
  const positions: Position[] = lv.positions.map((x) =>
    lv.missingQuantity.includes(x.key) ? { ...x, quantityMissing: true } : x,
  );
  return { ...p, positions, info: { gewerk: 'Trockenbau' } };
}

function gbn(p: Project): string {
  return serializeProject(p);
}

describe('lvstudio-lv/1 from a .gbn project', () => {
  it('writes every position with OZ, lot, title, kind, unit and quantity; missing stays null', () => {
    const p = nordtor();
    const first = p.positions[0] as Position;
    const withMissing = {
      ...p,
      positions: [{ ...first, quantityMissing: true }, ...p.positions.slice(1)],
    };
    const q = readSource(gbn(withMissing), 'Nordtor.gbn');
    if (!q.ok) throw new Error(q.grund);
    const r = lvJson(q.quelle);
    if (!r.ok) throw new Error(r.grund);
    expect(r.lv.format).toBe(LV_JSON_FORMAT);
    expect(r.lv.projekt.projektformat).toMatch(/^gbn\//);
    const lv = r.lv.lvs[0];
    expect(lv?.gewerk).toBe('Trockenbau');
    expect(lv?.positionen).toHaveLength(p.positions.length);
    const a = lv?.positionen[0];
    expect(a).toMatchObject({ oz: first.oz, menge: null, mengeFehlt: true, auftragspreis: null });
    expect(a?.los).toBe(first.oz.split('.')[0]);
    expect(lv?.positionen[1]?.menge).toBeGreaterThan(0);
    expect(lv?.positionen.every((x) => x.kostengruppe === null)).toBe(true);
    expect(lv?.hinweise.join(' ')).toMatch(/ohne vom Planer bestätigte Kostengruppe/);
  });

  it('carries a quantity row’s component id, section and properties (gbn/13)', () => {
    const p = nordtor();
    const first = p.positions[0] as Position;
    const row = {
      subjectKind: 'bauteil' as const,
      roomId: 'W-0815',
      roomName: 'Trennwand Achse 3',
      storey: 'EG',
      floorArea: null,
      perimeter: null,
      height: null,
      effectiveHeight: null,
      base: 12.5,
      deduction: 0,
      quantity: 12.5,
      elementId: '2O2Fr$t4X7Zf8NOew3FLOH',
      section: 'BA2',
      properties: { Seite: 'Süd' },
    };
    const q = readSource(
      gbn({ ...p, positions: [{ ...first, contributions: [row] }] }),
      'Nordtor.gbn',
    );
    if (!q.ok) throw new Error(q.grund);
    const r = lvJson(q.quelle);
    if (!r.ok) throw new Error(r.grund);
    expect(r.lv.lvs[0]?.positionen[0]?.mengenzeilen).toEqual([
      {
        bezug: 'bauteil',
        id: 'W-0815',
        name: 'Trennwand Achse 3',
        geschoss: 'EG',
        menge: 12.5,
        elementId: '2O2Fr$t4X7Zf8NOew3FLOH',
        bauabschnitt: 'BA2',
        merkmale: { Seite: 'Süd' },
        anteil: 1,
      },
    ]);
  });

  it('a row states its share of the position; the Abrechnung award is the price when no file is given (0056)', () => {
    const p = nordtor();
    const first = p.positions[0] as Position;
    const row = (id: string, quantity: number) => ({
      subjectKind: 'bauteil' as const, roomId: id, roomName: id, storey: 'EG', floorArea: null, perimeter: null,
      height: null, effectiveHeight: null, base: quantity, deduction: 0, quantity,
    });
    const withContract: Project = {
      ...p,
      positions: [{ ...first, contributions: [row('A', 30), row('B', 10)] }, ...p.positions.slice(1)],
      workState: {
        abrechnung: { vertrag: { auftragnehmer: 'Musterbau', datum: '2026-11-02', quelle: 'Musterbau (aus dem Preisspiegel)', art: 'preisspiegel', positionen: [{ oz: first.oz, ep: 41.5 }] } },
      },
    };
    const q = readSource(gbn(withContract), 'Nordtor.gbn');
    if (!q.ok) throw new Error(q.grund);
    const r = lvJson(q.quelle);
    if (!r.ok) throw new Error(r.grund);
    const lv = r.lv.lvs[0];
    expect(lv?.auftrag).toEqual({ auftragnehmer: 'Musterbau', datum: '2026-11-02', quelle: 'Musterbau (aus dem Preisspiegel)' });
    expect(lv?.positionen[0]?.mengenzeilen.map((m) => m.anteil)).toEqual([0.75, 0.25]);
    expect(lv?.positionen[0]?.auftragspreis).toEqual({ wert: 41.5, quelle: 'x84', datei: 'Musterbau (aus dem Preisspiegel)', bieter: 'Musterbau' });
    // A position the award has no price for stays without one — never 0.
    expect(lv?.positionen[1]?.auftragspreis).toBeNull();
  });

  it('exports only the planner’s cost groups, never a proposal', () => {
    const p = nordtor();
    const [a, b] = p.positions as [Position, Position];
    const withCostGroup: Project = {
      ...p,
      workState: {
        kostenZuordnung: [
          {
            ebene: 'position',
            lv: p.name,
            schluessel: a.key,
            kg: '342',
            gewerk: null,
            herkunft: 'planer',
          },
          {
            ebene: 'position',
            lv: p.name,
            schluessel: b.key,
            kg: '345',
            gewerk: null,
            herkunft: 'vorschlag',
          },
        ],
      },
    };
    const q = readSource(gbn(withCostGroup), 'Nordtor.gbn');
    if (!q.ok) throw new Error(q.grund);
    const r = lvJson(q.quelle);
    if (!r.ok) throw new Error(r.grund);
    const [x, y] = r.lv.lvs[0]?.positionen ?? [];
    expect(x?.kostengruppe).toEqual({ kg: '342', ebene: 'position', herkunft: 'planer' });
    expect(y?.kostengruppe).toBeNull();
  });
});

describe('awarded prices (X86, else the chosen X84)', () => {
  const source = () => {
    const q = readSource(gbn(nordtor()), 'Nordtor.gbn');
    if (!q.ok) throw new Error(q.grund);
    return q.quelle;
  };

  it('takes the unit price per OZ from the X86', () => {
    const x86 = readArg(X86);
    const r = lvJson(source(), {
      auftrag: { x86: [{ datei: x86, bieter: 'Hanseklar (fiktiv)' }] },
    });
    if (!r.ok) throw new Error(r.grund);
    const pos = r.lv.lvs[0]?.positionen ?? [];
    const withPart = pos.filter((p) => p.auftragspreis !== null);
    expect(withPart.length).toBeGreaterThan(0);
    const first = withPart[0];
    const fromFile = x86.positionen.find((p) => p.oz === first?.oz);
    expect(first?.auftragspreis).toEqual({
      wert: fromFile?.ep,
      quelle: 'x86',
      datei: X86,
      bieter: 'Hanseklar (fiktiv)',
    });
    expect(r.lv.auftragsdateien).toEqual([
      { datei: X86, quelle: 'x86', bieter: 'Hanseklar (fiktiv)' },
    ]);
    expect(r.lv.hinweise.join(' ')).toMatch(/eigenen GAEB-Leser; an Dateien aus einem AVA-Programm geprüft, an anderen nicht — Ergebnis prüfen\.$/);
  });

  it('falls back to the X84 where the X86 has nothing', () => {
    const x86 = readArg(X86);
    const withoutFirst = { ...x86, positionen: x86.positionen.slice(1) };
    const r = lvJson(source(), {
      auftrag: { x86: [{ datei: withoutFirst }], x84: [{ datei: readArg(X84) }] },
    });
    if (!r.ok) throw new Error(r.grund);
    const first = r.lv.lvs[0]?.positionen.find((p) => p.oz === x86.positionen[0]?.oz);
    expect(first?.auftragspreis?.quelle).toBe('x84');
  });

  it('refuses several X84 without a choice — the cheapest is not the award', () => {
    const a = readArg(X84);
    const b = { ...a, dateiName: 'Angebot_Zweiter.X84' };
    const r = lvJson(source(), { auftrag: { x84: [{ datei: a }, { datei: b }] } });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toMatch(/2 Angebote \(X84\) ohne Wahl/);
    const chosen = lvJson(source(), {
      auftrag: { x84: [{ datei: a }, { datei: b }], gewaehlt: 'Angebot_Zweiter.X84' },
    });
    expect(chosen.ok && chosen.lv.auftragsdateien.map((d) => d.datei)).toEqual([
      'Angebot_Zweiter.X84',
    ]);
  });

  it('matches the full OZ: a price of lot 6 never reaches lot 1', () => {
    const x86 = readArg(X86);
    const lot6 = {
      ...x86,
      positionen: x86.positionen.map((p) => ({ ...p, oz: p.oz.replace(/^\d+\./, '6.') })),
    };
    const r = lvJson(source(), { auftrag: { x86: [{ datei: lot6 }] } });
    if (!r.ok) throw new Error(r.grund);
    expect(r.lv.lvs[0]?.positionen.every((p) => p.auftragspreis === null)).toBe(true);
    expect(r.lv.lvs[0]?.hinweise.join(' ')).toMatch(/ohne Auftragspreis/);
  });

  it('refuses a file of the wrong phase', () => {
    const r = lvJson(source(), { auftrag: { x86: [{ datei: readArg(X84) }] } });
    expect(!r.ok && r.grund).toMatch(/ist X84, erwartet X86/);
  });
});

describe('lvstudio-lv/1 from an .lvprojekt', () => {
  it('exports every Spur with an LV, named and lotted as the app names it', () => {
    let stack = exampleStack();
    const track = stack.tracks.find((s) => s.trade !== null && s.id.endsWith('/lv-erstellung'));
    if (!track) throw new Error('kein Workflow');
    stack = setContent(stack, track.id, JSON.parse(gbn(nordtor())), {
      now: '2026-10-28T10:00:00.000Z',
      who: 'a. muster',
    });
    const q = readSource(serialize(stack), 'Demo.lvprojekt');
    if (!q.ok) throw new Error(q.grund);
    const r = lvJson(q.quelle);
    if (!r.ok) throw new Error(r.grund);
    expect(r.lv.lvs).toHaveLength(1);
    const lv = r.lv.lvs[0];
    expect(lv?.spur).toBe(track.id);
    expect(lv?.name).toContain(track.name);
    const trade = stack.trades.find((g) => g.id === track.trade);
    expect(lv?.gewerk).toBe(trade?.name);
    expect(lv?.los).toBe(trade?.lot ?? null);
  });

  it('refuses something that is no project, with the reason', () => {
    const q = readSource('{"x":1}', 'x.json');
    expect(!q.ok && q.grund).toMatch(/weder eine LV-Studio-Projektdatei/);
  });
});

describe('the CLI', () => {
  it('writes lv.json with the X86 prices and reports what it did', async () => {
    const dir = fs.mkdtempSync(join(os.tmpdir(), 'lv-export-'));
    fs.writeFileSync(join(dir, 'Nordtor.gbn'), gbn(nordtor()));
    fs.copyFileSync(join(FOLDER, X86), join(dir, X86));
    const from: string[] = [];
    const error: string[] = [];
    const code = await main(['Nordtor.gbn', '--x86', X86, '-o', 'lv.json'], {
      aus: (t) => from.push(t),
      fehler: (t) => error.push(t),
      cwd: dir,
    });
    expect(error.join('')).toBe('');
    expect(code).toBe(0);
    expect(from.join('')).toMatch(/lv\.json: 1 LV, \d+ Positionen/);
    const lv = JSON.parse(fs.readFileSync(join(dir, 'lv.json'), 'utf8'));
    expect(lv.format).toBe('lvstudio-lv/1');
    expect(lv.lvs[0].positionen.some((p: { auftragspreis: unknown }) => p.auftragspreis)).toBe(
      true,
    );
  });

  it('prints the schema, and answers a usage error with exit code 2', async () => {
    const from: string[] = [];
    expect(await main(['--schema'], { aus: (t) => from.push(t), fehler: () => {} })).toBe(0);
    expect(JSON.parse(from.join('')).$id).toBe(LV_JSON_SCHEMA.$id);
    expect(await main(['--x86'], { aus: () => {}, fehler: () => {} })).toBe(2);
    expect(await main([], { aus: () => {}, fehler: () => {} })).toBe(2);
  });
});
