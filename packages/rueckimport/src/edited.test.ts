import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGaeb } from '@lv-studio/gaeb';
import { describe, expect, it } from 'vitest';
import { readAvaFile, readEditedLv, PHASE_NAME, compare } from './index.js';

const FOLDER = join(import.meta.dirname, '..', '..', '..', 'beispiele', 'feuerwache-nordtor');
const X83 = '01_LV_Trockenbau_Nordtor.X83';
const X84 = '02_Angebot_Hanseklar_Trockenbau_Nordtor.X84';
const X83_EDITED = '08_LV_aus_AVA_bearbeitet.X83';
const text = (name: string) => readFileSync(join(FOLDER, name), 'utf8');

describe('Bearbeitetes LV aus der AVA (0048)', () => {
  it('reads an X83 with its titles — the price return still refuses it', () => {
    const r = readEditedLv(text(X83), X83);
    if (!r.ok) throw new Error(r.fehler);
    expect(r.datei.phase).toBe('83');
    expect(r.datei.positionen).toHaveLength(15);
    // What was the lot is the level-1 Gliederungspunkt (gbn/23).
    expect(r.titel.map((t) => t.key)).toEqual(['1', '1.01', '1.02', '1.03', '1.04']);
    expect(r.titel[1]?.name).toBe('Metallständerwände');
    expect(r.datei.positionen.every((p) => p.ep === null)).toBe(true);
    // No „ohne <UP>“ line for an X83: it has no prices by definition.
    expect(r.bericht.some((m) => m.text.includes('ohne <UP>'))).toBe(false);
    expect(readAvaFile(text(X83), X83).ok).toBe(false);
  });

  it('refuses X81 as an edited LV with the reason — the comparison is built for X83', () => {
    const x81 = text(X83).replace('<DP>83</DP>', '<DP>81</DP>').replace('DA83', 'DA81');
    const r = readEditedLv(x81, 'LV.X81');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.fehler).toContain('X81 wird als bearbeitetes LV nicht gelesen');
      expect(r.fehler).toContain('als X83 ausgeben');
    }
  });

  it('reads an X84 as before (prices, bidder comment) and says the phase assumption', () => {
    const r = readEditedLv(text(X84), X84);
    if (!r.ok) throw new Error(r.fehler);
    expect(r.datei.phase).toBe('84');
    expect(r.datei.positionen.filter((p) => p.ep !== null)).toHaveLength(15);
    expect(r.bericht.some((m) => m.text.includes('Annahme: gleicher Aufbau wie X82'))).toBe(true);
    expect(r.titel).toHaveLength(5);
  });

  it('the demo file 08: 16 items, 5 titles under the level-1 Gliederungspunkt, the Ausführungsbeschreibung without quantity and unit', () => {
    const r = readEditedLv(text(X83_EDITED), X83_EDITED);
    if (!r.ok) throw new Error(r.fehler);
    expect(r.datei.positionen).toHaveLength(16);
    expect(r.titel.find((t) => t.key === '1.05')?.name).toBe('Aufenthaltsbereich');
    const from = r.datei.positionen.find((p) => p.oz === '1.01.0005');
    expect(from).toMatchObject({ menge: null, einheit: '' });
    expect(r.datei.positionen.some((p) => p.oz === '1.02.0030')).toBe(false);
  });

  it('a returned X83 compares with the LV like any return: no price is a deviation, a quantity is', () => {
    const r = readEditedLv(text(X83_EDITED), X83_EDITED);
    if (!r.ok) throw new Error(r.fehler);
    const v = compare(importGaeb(text(X83), X83).positions, r.datei);
    expect(v.zahlen.epGeaendert).toBe(0);
    expect(v.zahlen.mengeGeaendert).toBe(1);
    expect(PHASE_NAME[v.phase]).toBe('X83 (bearbeitetes LV)');
  });

  it('an unknown phase is refused with what is read', () => {
    const r = readEditedLv('<GAEB><Award><DP>85</DP></Award></GAEB>', 'LV.X85');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toContain('X85 wird nicht gelesen');
  });
});
